"""BiRefNet for PyTorch, only what is needed to use the finished model.

Rewritten from https://github.com/ZhengPeng7/BiRefNet (MIT, Copyright (c) 2024 ZhengPeng) and the
Swin Transformer it builds on (MIT, Copyright (c) Microsoft Corporation), without the training code
and without timm, kornia and transformers. The names of the parts match the published weights.
"""
import warnings

import torch
import torch.nn.functional as F
from torch import nn
from torchvision.ops import deform_conv2d

warnings.filterwarnings("ignore", message="Mem Efficient attention")  # it says so once per start; harmless

WINDOW = 12
CH = [3072, 1536, 768, 384]  # each stage twice: the picture at full and at half size


def to_size(x, size):
    return x if x.shape[2:] == size else F.interpolate(x, size=size, mode="bilinear", align_corners=True)


# ---------- the backbone: Swin-L ----------

def windows(x):
    b, h, w, c = x.shape
    x = x.view(b, h // WINDOW, WINDOW, w // WINDOW, WINDOW, c)
    return x.permute(0, 1, 3, 2, 4, 5).reshape(-1, WINDOW * WINDOW, c)


def unwindows(x, h, w):
    x = x.view(-1, h // WINDOW, w // WINDOW, WINDOW, WINDOW, x.shape[-1])
    return x.permute(0, 1, 3, 2, 4, 5).reshape(x.shape[0], h, w, -1)


def shift_mask(h, w, device):
    """Which places in a shifted window may look at each other: only those that are real neighbours."""
    zone = torch.zeros(1, h, w, 1, device=device)
    cuts = (slice(0, -WINDOW), slice(-WINDOW, -(WINDOW // 2)), slice(-(WINDOW // 2), None))
    for i, a in enumerate(cuts):
        for j, b in enumerate(cuts):
            zone[:, a, b] = i * 3 + j
    zone = windows(zone)[..., 0]
    return (zone[:, None] != zone[:, :, None]).float() * -100


class Attention(nn.Module):
    def __init__(self, dim, heads):
        super().__init__()
        self.heads = heads
        self.relative_position_bias_table = nn.Parameter(torch.zeros((2 * WINDOW - 1) ** 2, heads))
        self.register_buffer("relative_position_index", torch.zeros(WINDOW ** 2, WINDOW ** 2, dtype=torch.long))
        self.qkv = nn.Linear(dim, dim * 3)
        self.proj = nn.Linear(dim, dim)

    def forward(self, x, mask):
        b, n, c = x.shape
        q, k, v = self.qkv(x).view(b, n, 3, self.heads, c // self.heads).permute(2, 0, 3, 1, 4)
        bias = self.relative_position_bias_table[self.relative_position_index].permute(2, 0, 1)[None]
        if mask is not None:
            bias = (bias + mask[:, None].to(bias.dtype)).repeat(b // len(mask), 1, 1, 1)
        x = F.scaled_dot_product_attention(q, k, v, attn_mask=bias)
        return self.proj(x.transpose(1, 2).reshape(b, n, c))


class Mlp(nn.Module):
    def __init__(self, dim):
        super().__init__()
        self.fc1, self.fc2 = nn.Linear(dim, dim * 4), nn.Linear(dim * 4, dim)

    def forward(self, x):
        return self.fc2(F.gelu(self.fc1(x)))


class SwinBlock(nn.Module):
    def __init__(self, dim, heads, shift):
        super().__init__()
        self.shift = shift
        self.norm1, self.attn = nn.LayerNorm(dim), Attention(dim, heads)
        self.norm2, self.mlp = nn.LayerNorm(dim), Mlp(dim)

    def forward(self, x, mask):  # x: batch, height, width, channels
        h, w = x.shape[1:3]
        y = F.pad(self.norm1(x), (0, 0, 0, -w % WINDOW, 0, -h % WINDOW))
        ph, pw = y.shape[1:3]
        if self.shift:
            y = torch.roll(y, (-self.shift, -self.shift), (1, 2))
        y = unwindows(self.attn(windows(y), mask if self.shift else None), ph, pw)
        if self.shift:
            y = torch.roll(y, (self.shift, self.shift), (1, 2))
        x = x + y[:, :h, :w]
        return x + self.mlp(self.norm2(x))


class Downsample(nn.Module):
    def __init__(self, dim):
        super().__init__()
        self.reduction, self.norm = nn.Linear(4 * dim, 2 * dim, bias=False), nn.LayerNorm(4 * dim)

    def forward(self, x):
        x = F.pad(x, (0, 0, 0, x.shape[2] % 2, 0, x.shape[1] % 2))
        x = torch.cat([x[:, 0::2, 0::2], x[:, 1::2, 0::2], x[:, 0::2, 1::2], x[:, 1::2, 1::2]], -1)
        return self.reduction(self.norm(x))


class Stage(nn.Module):
    def __init__(self, dim, depth, heads, last):
        super().__init__()
        self.blocks = nn.ModuleList(SwinBlock(dim, heads, WINDOW // 2 * (i % 2)) for i in range(depth))
        self.downsample = None if last else Downsample(dim)

    def forward(self, x):
        h, w = (s + -s % WINDOW for s in x.shape[1:3])
        mask = shift_mask(h, w, x.device)
        for block in self.blocks:
            x = block(x, mask)
        return x, x if self.downsample is None else self.downsample(x)


class PatchEmbed(nn.Module):
    def __init__(self, dim):
        super().__init__()
        self.proj, self.norm = nn.Conv2d(3, dim, 4, 4), nn.LayerNorm(dim)

    def forward(self, x):
        return self.norm(self.proj(x).permute(0, 2, 3, 1))


class Swin(nn.Module):
    def __init__(self, dim=192, depths=(2, 2, 18, 2), heads=(6, 12, 24, 48)):
        super().__init__()
        self.patch_embed = PatchEmbed(dim)
        self.layers = nn.ModuleList(Stage(dim << i, d, n, i == 3) for i, (d, n) in enumerate(zip(depths, heads)))
        for i in range(4):
            self.add_module(f"norm{i}", nn.LayerNorm(dim << i))

    def forward(self, x):
        x, outs = self.patch_embed(x), []
        for i, layer in enumerate(self.layers):
            out, x = layer(x)
            outs.append(getattr(self, f"norm{i}")(out).permute(0, 3, 1, 2))
        return outs


# ---------- the decoder ----------

class DeformableConv(nn.Module):
    def __init__(self, inp, out, k):
        super().__init__()
        self.pad = k // 2
        self.offset_conv = nn.Conv2d(inp, 2 * k * k, k, padding=self.pad)
        self.modulator_conv = nn.Conv2d(inp, k * k, k, padding=self.pad)
        self.regular_conv = nn.Conv2d(inp, out, k, padding=self.pad, bias=False)

    def forward(self, x):
        return deform_conv2d(x, self.offset_conv(x), self.regular_conv.weight, padding=self.pad,
                             mask=2 * torch.sigmoid(self.modulator_conv(x)))


class Deformed(nn.Module):
    def __init__(self, inp, out, k):
        super().__init__()
        self.atrous_conv, self.bn = DeformableConv(inp, out, k), nn.BatchNorm2d(out)

    def forward(self, x):
        return F.relu(self.bn(self.atrous_conv(x)))


class Aspp(nn.Module):
    def __init__(self, dim):
        super().__init__()
        self.aspp1 = Deformed(dim, 256, 1)
        self.aspp_deforms = nn.ModuleList(Deformed(dim, 256, k) for k in (1, 3, 7))
        self.global_avg_pool = nn.Sequential(
            nn.AdaptiveAvgPool2d(1), nn.Conv2d(dim, 256, 1, bias=False), nn.BatchNorm2d(256), nn.ReLU())
        self.conv1, self.bn1 = nn.Conv2d(256 * 5, dim, 1, bias=False), nn.BatchNorm2d(dim)

    def forward(self, x):
        parts = [self.aspp1(x), *(d(x) for d in self.aspp_deforms),
                 self.global_avg_pool(x).expand(-1, -1, *x.shape[2:])]
        return F.relu(self.bn1(self.conv1(torch.cat(parts, 1))))


class Block(nn.Module):
    def __init__(self, inp, out):
        super().__init__()
        self.conv_in, self.bn_in = nn.Conv2d(inp, 64, 3, padding=1), nn.BatchNorm2d(64)
        self.dec_att = Aspp(64)
        self.conv_out, self.bn_out = nn.Conv2d(64, out, 3, padding=1), nn.BatchNorm2d(out)

    def forward(self, x):
        return self.bn_out(self.conv_out(self.dec_att(F.relu(self.bn_in(self.conv_in(x))))))


class Lateral(nn.Module):
    def __init__(self, dim):
        super().__init__()
        self.conv = nn.Conv2d(dim, dim, 1)

    def forward(self, x):
        return self.conv(x)


class FromPicture(nn.Module):
    """Feeds the picture itself in again, folded to the size of the step."""

    def __init__(self, inp, out):
        super().__init__()
        self.conv1, self.conv_out = nn.Conv2d(inp, 64, 3, padding=1), nn.Conv2d(64, out, 3, padding=1)

    def forward(self, picture, h, w):
        b, c, H, W = picture.shape
        x = picture.view(b, c, H // h, h, W // w, w).permute(0, 1, 2, 4, 3, 5).reshape(b, -1, h, w)
        return self.conv_out(self.conv1(x))


class Decoder(nn.Module):
    def __init__(self):
        super().__init__()
        extra = [CH[0] // 8, CH[0] // 8, CH[1] // 8, CH[2] // 8, CH[3] // 8]
        for i, n in enumerate(extra):
            self.add_module(f"ipt_blk{5 - i}", FromPicture(3 * 4 ** (5 - i if i < 4 else 0), n))
        for i, out in enumerate([*CH[1:], CH[3] // 2]):
            self.add_module(f"decoder_block{4 - i}", Block(CH[i] + extra[i], out))
        for i in range(3):
            self.add_module(f"lateral_block{4 - i}", Lateral(CH[i + 1]))
            self.add_module(f"gdt_convs_{4 - i}", nn.Sequential(
                nn.Conv2d(CH[i + 1], 16, 3, padding=1), nn.BatchNorm2d(16), nn.ReLU()))
            self.add_module(f"gdt_convs_attn_{4 - i}", nn.Sequential(nn.Conv2d(16, 1, 1)))
        self.conv_out1 = nn.Sequential(nn.Conv2d(CH[3] // 2 + extra[4], 1, 1))

    def forward(self, picture, x1, x2, x3, x4):
        part = lambda name, n: getattr(self, f"{name}{n}")
        x = x4
        for n, skip in ((4, x3), (3, x2), (2, x1)):
            x = torch.cat((x, part("ipt_blk", n + 1)(picture, *x.shape[2:])), 1)
            x = part("decoder_block", n)(x)
            x = x * part("gdt_convs_attn_", n)(part("gdt_convs_", n)(x)).sigmoid()
            x = to_size(x, skip.shape[2:]) + part("lateral_block", n)(skip)
        x = self.decoder_block1(torch.cat((x, self.ipt_blk2(picture, *x.shape[2:])), 1))
        x = to_size(x, picture.shape[2:])
        return self.conv_out1(torch.cat((x, self.ipt_blk1(picture, *x.shape[2:])), 1))


class BiRefNet(nn.Module):
    """Takes a 1024 x 1024 picture (ImageNet mean and deviation); a sigmoid turns the answer into a mask."""

    def __init__(self):
        super().__init__()
        self.bb = Swin()
        self.squeeze_module = nn.Sequential(Block(CH[0] + CH[1] + CH[2] + CH[3], CH[0]))
        self.decoder = Decoder()

    def forward(self, x):
        half = to_size(x, (x.shape[2] // 2, x.shape[3] // 2))
        x1, x2, x3, x4 = (torch.cat((a, to_size(b, a.shape[2:])), 1) for a, b in zip(self.bb(x), self.bb(half)))
        x4 = self.squeeze_module(torch.cat([to_size(f, x4.shape[2:]) for f in (x1, x2, x3)] + [x4], 1))
        return self.decoder(x, x1, x2, x3, x4)


def load(path: str) -> BiRefNet:
    weights = torch.load(path, map_location="cpu", weights_only=True, mmap=True)
    weights = {k.removeprefix("module.").removeprefix("_orig_mod."): v for k, v in weights.items()}
    with torch.device("meta"):
        net = BiRefNet()
    # these are used in training only
    unused = ("decoder.conv_ms_spvn_", "decoder.gdt_convs_pred_")
    net.load_state_dict({k: v for k, v in weights.items() if not k.startswith(unused)}, assign=True)
    return net.eval().requires_grad_(False)
