# Faint thin lines away from solid content (a squeezed strand shows as a dim 1-2px line).
import sys, numpy as np
from PIL import Image
from scipy import ndimage
for path in sys.argv[1:]:
    im = np.array(Image.open(path).convert('RGB')).astype(np.float32)
    b = im.max(-1)
    solid = ndimage.binary_dilation(b > 110, iterations=2)
    faint = (b > 8) & (b < 90) & ~solid
    faint[:60] = False  # labels
    lab, n = ndimage.label(faint, structure=np.ones((3, 3)))
    out = []
    for i, s in enumerate(ndimage.find_objects(lab)):
        h, w = s[0].stop - s[0].start, s[1].stop - s[1].start
        if h >= 6 and w <= 3:
            out.append((s[1].start, s[0].start, h, w))
    print(path.split('/')[-1], 'faint px', int(faint.sum()), 'lines', len(out), out[:10])
