"""Run the unmodified pinned official Python runtime on the exact same saved PNGs.
Never downloads or uploads document data. All paths must stay in benchmarks/private or generated.
"""
import argparse, hashlib, json, pathlib, sys, time
parser=argparse.ArgumentParser()
parser.add_argument('--images', required=True)
parser.add_argument('--output', required=True)
args=parser.parse_args()
root=pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(root / 'vendor' / 'openthai'))
from runtime.line_engine import LineOCR
import cv2
model=root / 'public' / 'models' / 'openthai-v2.2.1'
ocr=LineOCR(model,threads=1,runtime={'backend':'onnxruntime','ort_low_memory':True})
results=[]
for image in sorted(pathlib.Path(args.images).glob('*.png')):
    start=time.perf_counter()
    result=ocr.read(str(image))
    rgba=cv2.cvtColor(cv2.imread(str(image),cv2.IMREAD_COLOR),cv2.COLOR_BGR2RGBA)
    results.append({'image':image.name,'imageSHA256':hashlib.sha256(rgba.tobytes()).hexdigest(),'durationMs':(time.perf_counter()-start)*1000,'result':result})
pathlib.Path(args.output).write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf8')
