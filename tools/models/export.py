"""Turns the published PyTorch weights into files the page can run, with WebGPU or on the processor.

    python export.py <folder with the .pth files> <output folder>

Every model gets two small graphs, `<name>.half.onnx` and `<name>.full.onnx`, that share one file of
half precision weights, `<name>.bin`. The full one widens them while loading: for graphics cards
without half precision, and for the processor.
"""
import gc
import hashlib
import sys
from pathlib import Path

import numpy as np
import onnx
import torch
import torch.nn.functional as F
from onnx import TensorProto, helper, numpy_helper
from onnx.external_data_helper import set_external_data
from onnxruntime.transformers.float16 import convert_float_to_float16
from spandrel import ModelLoader

import birefnet

LARGE = 1024  # tensors of fewer bytes stay in the graph, where shape inference can see them


def deform_conv(self, x):
    """The same as deform_conv2d, from operations WebGPU has: look up the points, then an ordinary
    convolution in steps of the kernel size. One kernel row at a time, to keep the memory small."""
    k, p = self.regular_conv.kernel_size[0], self.pad
    b, _, h, w = x.shape
    offset = self.offset_conv(x).view(b, k, k, 2, h, w)
    weight = 2 * torch.sigmoid(self.modulator_conv(x))
    ys = torch.arange(h, dtype=x.dtype).view(1, h, 1)
    xs = torch.arange(w, dtype=x.dtype).view(1, 1, w)
    ks = torch.arange(k, dtype=x.dtype).view(k, 1, 1) - p
    out = 0
    for i in range(k):
        gy, gx = offset[:, i, :, 0] + ys + (i - p), offset[:, i, :, 1] + xs + ks
        grid = torch.stack((gx * 2 / (w - 1) - 1, gy * 2 / (h - 1) - 1), -1)
        grid = grid.permute(0, 2, 3, 1, 4).reshape(b, h, w * k, 2)
        points = F.grid_sample(x, grid, mode="bilinear", padding_mode="zeros", align_corners=True)
        m = weight[:, i * k:(i + 1) * k].permute(0, 2, 3, 1).reshape(b, 1, h, w * k)
        out = out + F.conv2d(points * m, self.regular_conv.weight[:, :, i:i + 1], stride=(1, k))
    return out


def decode(self, picture, x1, x2, x3, x4):
    """The same as Decoder.forward, except for its end. That enlarges 192 layers to the full size, 0.8 GB,
    only to add them up. Adding up first and enlarging one layer gives the same numbers."""
    part = lambda name, n: getattr(self, f"{name}{n}")
    x = x4
    for n, skip in ((4, x3), (3, x2), (2, x1)):
        x = torch.cat((x, part("ipt_blk", n + 1)(picture, *x.shape[2:])), 1)
        x = part("decoder_block", n)(x)
        x = x * part("gdt_convs_attn_", n)(part("gdt_convs_", n)(x)).sigmoid()
        x = birefnet.to_size(x, skip.shape[2:]) + part("lateral_block", n)(skip)
    x = self.decoder_block1(torch.cat((x, self.ipt_blk2(picture, *x.shape[2:])), 1))
    last, n = self.conv_out1[0], x.shape[1]
    small = F.conv2d(x, last.weight[:, :n], last.bias)
    own = self.ipt_blk1
    # two convolutions in a row, the second one mixing layers only: as one
    weight = torch.einsum("oc,cihw->oihw", last.weight[:, n:, 0, 0], own.conv_out.weight)
    bias = last.weight[:, n:, 0, 0] @ own.conv_out.bias
    return birefnet.to_size(small, picture.shape[2:]) + F.conv2d(own.conv1(picture), weight, bias, padding=1)


class Plain(torch.nn.Module):
    """The exporter trips over some models' own forward signature."""

    def __init__(self, net):
        super().__init__()
        self.net = net

    def forward(self, x):
        return self.net(x)


def to_onnx(net, example, any_size: bool) -> onnx.ModelProto:
    side = lambda name: torch.export.Dim(name, min=16, max=4096)
    program = torch.onnx.export(
        Plain(net).eval(), (example,), dynamo=True, opset_version=18, input_names=["x"], output_names=["y"],
        dynamic_shapes={"x": {2: side("h"), 3: side("w")}} if any_size else None)
    return program.model_proto


class Weights:
    """One file for the large tensors of several graphs; the same bytes are kept once."""

    def __init__(self, path: Path):
        self.path, self.file, self.at, self.known = path, open(path, "wb"), 0, {}

    def put(self, t: TensorProto):
        raw = numpy_helper.to_array(t).tobytes()
        key = hashlib.sha256(raw).digest()
        if key not in self.known:
            self.file.write(b"\0" * (-self.at % 64))
            self.at += -self.at % 64
            self.known[key] = self.at
            self.file.write(raw)
            self.at += len(raw)
        t.ClearField("float_data"), t.ClearField("int32_data")
        t.raw_data = raw
        set_external_data(t, self.path.name, self.known[key], len(raw))
        t.ClearField("raw_data")


def widened(model: onnx.ModelProto, half: onnx.ModelProto) -> onnx.ModelProto:
    """Full precision, from the weights of the half precision one."""
    casts, narrow = [], {t.name: t for t in half.graph.initializer}
    for t in model.graph.initializer:
        a = numpy_helper.to_array(t)
        if a.dtype == np.float32 and a.nbytes > LARGE:
            name = t.name
            t.CopyFrom(narrow[name])  # the converter has its own way with very small numbers
            t.name = name + ".half"
            casts.append(helper.make_node("Cast", [t.name], [name], name=name + ".widen", to=TensorProto.FLOAT))
    nodes = casts + list(model.graph.node)
    del model.graph.node[:]
    model.graph.node.extend(nodes)
    return model


def write(name: str, model: onnx.ModelProto, out: Path):
    weights = Weights(out / f"{name}.bin")
    half = onnx.ModelProto()
    half.CopyFrom(model)
    half = convert_float_to_float16(half, keep_io_types=True, op_block_list=[])
    full = widened(model, half)
    for flavour, m in (("half", half), ("full", full)):
        for t in m.graph.initializer:
            if t.ByteSize() > LARGE:
                weights.put(t)
        del m.graph.value_info[:]  # worked out again while loading; large
        for n in m.graph.node:
            n.doc_string = ""
            del n.metadata_props[:]
        (out / f"{name}.{flavour}.onnx").write_bytes(m.SerializeToString())
    weights.file.close()


def main():
    source, out = map(Path, sys.argv[1:])
    out.mkdir(parents=True, exist_ok=True)
    torch.manual_seed(1)
    for name, file in (("small", "realesr-general-x4v3.pth"), ("heavy", "RealESRGAN_x4plus.pth")):
        net = ModelLoader(device="cpu").load_from_file(str(source / file)).model.eval().float()
        write(name, to_onnx(net, torch.rand(1, 3, 192, 256), any_size=True), out)

    # the precise background model, and the authors' light edition of it for devices with little memory
    background("mask", source / "BiRefNet-general-epoch_244.pth", out)
    birefnet.WINDOW, birefnet.CH = 7, [1536, 768, 384, 192]
    birefnet.Swin.__init__.__defaults__ = (96, (2, 2, 6, 2), (3, 6, 12, 24))
    background("lite", source / "BiRefNet-general-bb_swin_v1_tiny-epoch_232.pth", out)


def background(name: str, file: Path, out: Path):
    net = birefnet.load(str(file)).float()
    x = torch.rand(1, 3, 512, 512)
    aspp = net.decoder.decoder_block4.dec_att.aspp_deforms[2].atrous_conv
    y = torch.rand(1, 64, 32, 32)
    theirs = birefnet.Decoder.forward, birefnet.DeformableConv.forward
    with torch.inference_mode():
        before = net(x).sigmoid()
        birefnet.Decoder.forward = decode
        off = max((net(x).sigmoid() - before).abs().max().item(), (aspp(y) - deform_conv(aspp, y)).abs().max().item())
    if off > 1e-3:
        raise SystemExit(f"the rewritten parts of {name} are off by {off}")
    birefnet.DeformableConv.forward = deform_conv
    model = to_onnx(net, torch.rand(1, 3, 1024, 1024), any_size=False)
    birefnet.Decoder.forward, birefnet.DeformableConv.forward = theirs
    del net, x, before
    gc.collect()
    write(name, model, out)


main()
