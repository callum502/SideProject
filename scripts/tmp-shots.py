import base64,glob,io,os
from PIL import Image
for f in sorted(glob.glob('/tmp/shots/*.png')):
    b=io.BytesIO();im=Image.open(f).convert('RGB');im.resize((432,int(im.height*432/im.width))).save(b,'JPEG',quality=60)
    d=base64.b64encode(b.getvalue()).decode()
    for i in range(0,len(d),4000): print('SHOT',os.path.basename(f)[:-4],d[i:i+4000])
