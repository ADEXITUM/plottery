"""Optional one-time conversion for the Windows GPU, with a fixed word canvas."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[3]/'local/hand5-demo/dml'))
from models import DATA, Writer, torch

torch.backends.mha.set_fastpath_enabled(False)
writer = Writer()
for key, model in writer.models.items():
    args = (torch.zeros(2,1,64,288),torch.zeros(2,1,64,288),torch.ones(2,16,dtype=torch.long),torch.ones(2,dtype=torch.long))
    torch.onnx.export(model, args, str(DATA/f'{key}.onnx'), dynamo=False, opset_version=18,
                      input_names=['x','co','ids','t'], output_names=['eps'])
    print(key,'OK',flush=True)
