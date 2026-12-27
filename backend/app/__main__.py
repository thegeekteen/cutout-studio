import os
from pathlib import Path

import uvicorn

from .main import create_app

uvicorn.run(create_app(Path(os.environ.get("CUTOUT_DATA", "/data"))), host="0.0.0.0", port=8700, access_log=False)
