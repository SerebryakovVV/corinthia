"""Prepare generated artwork for desktop icon export without translucent interiors."""
from pathlib import Path

from PIL import Image

folder = Path(__file__).resolve().parent
image = Image.open(folder / "corinthia-capital-master.png").convert("RGBA")
# Keep the outer edge antialiasing; make near-opaque artwork pixels fully opaque.
image.putalpha(image.getchannel("A").point(lambda alpha: 255 if alpha >= 240 else alpha))
image.save(folder / "corinthia-capital.png")
