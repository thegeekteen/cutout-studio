import pytest

from app.worker import TILES, cuts


@pytest.mark.parametrize("most, pad", TILES.values())
def test_tiles_cover_every_side_exactly_once(most, pad):
    for length in range(32, 2001):
        size, tiles = cuts(length, most, pad)
        assert size <= min(most, length)
        at = 0
        for start, a, b in tiles:
            assert a == at and b > a                      # no gap, no overlap
            assert 0 <= start <= length - size            # inside the picture
            assert a == 0 or a - start >= pad             # sees enough on both sides of what it draws
            assert b == length or start + size - b >= pad
            at = b
        assert at == length


def test_common_width_takes_two_tiles():
    assert cuts(736, 512, 48) == (416, [(0, 0, 368), (320, 368, 736)])
