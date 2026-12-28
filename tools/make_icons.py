from PIL import Image, ImageDraw

S = 1024
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))

grad = Image.new("RGB", (S, S))
d = ImageDraw.Draw(grad)
c1 = (79, 70, 229)
c2 = (6, 182, 212)
for y in range(S):
    t = y / (S - 1)
    r = int(c1[0] + (c2[0] - c1[0]) * t)
    g = int(c1[1] + (c2[1] - c1[1]) * t)
    b = int(c1[2] + (c2[2] - c1[2]) * t)
    d.line([(0, y), (S, y)], fill=(r, g, b))

mask = Image.new("L", (S, S), 0)
md = ImageDraw.Draw(mask)
md.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.225), fill=255)
img.paste(grad, (0, 0), mask)

d = ImageDraw.Draw(img)
cx, cy = S / 2, S / 2
R = S * 0.30
lw = int(S * 0.058)

d.ellipse([cx - R, cy - R, cx + R, cy + R], outline=(255, 255, 255, 255), width=lw)
d.ellipse([cx - R, cy - R * 0.34, cx + R, cy + R * 0.34], outline=(255, 255, 255, 235), width=int(lw * 0.62))
d.ellipse([cx - R * 0.42, cy - R, cx + R * 0.42, cy + R], outline=(255, 255, 255, 235), width=int(lw * 0.62))
d.line([cx - R, cy, cx + R, cy], fill=(255, 255, 255, 235), width=int(lw * 0.62))

img.save("/tmp/icon_master.png")

out = "/workspace/arkbrowser/src-tauri/icons/"
sizes = {
    "32x32.png": 32,
    "64x64.png": 64,
    "128x128.png": 128,
    "128x128@2x.png": 256,
    "icon.png": 512,
    "Square150x150Logo.png": 150,
    "Square44x44Logo.png": 44,
    "StoreLogo.png": 50,
}
for name, sz in sizes.items():
    img.resize((sz, sz), Image.LANCZOS).save(out + name)

img.resize((256, 256), Image.LANCZOS).save(
    out + "icon.ico",
    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)
print("icons written")
