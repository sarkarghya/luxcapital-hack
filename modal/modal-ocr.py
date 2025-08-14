from typing import Optional
import modal
import base64
import io

app = modal.App("doc-ocr-jobs")

inference_image = modal.Image.debian_slim(python_version="3.12").pip_install(
    "accelerate==0.28.0",
    "huggingface_hub[hf_transfer]==0.27.1",
    "numpy<2",
    "tiktoken==0.6.0",
    "torch==2.5.1",
    "torchvision==0.20.1",
    "transformers==4.48.0",
    "verovio==4.3.1",
    "fastapi",
    "python-multipart",
)

MODEL_NAME = "ucaslcl/GOT-OCR2_0"
MODEL_REVISION = "cf6b7386bc89a54f09785612ba74cb12de6fa17c"
MODEL_CACHE_PATH = "/root/models"

model_cache = modal.Volume.from_name("hf-hub-cache", create_if_missing=True)

inference_image = inference_image.env(
    {"HF_HUB_CACHE": MODEL_CACHE_PATH, "HF_HUB_ENABLE_HF_TRANSFER": "1"}
)

def setup():
    import warnings
    from transformers import AutoModel, AutoTokenizer

    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        tokenizer = AutoTokenizer.from_pretrained(
            MODEL_NAME, revision=MODEL_REVISION, trust_remote_code=True
        )
        
        # Properly configure pad token to avoid warnings
        if tokenizer.pad_token is None:
            tokenizer.pad_token = tokenizer.eos_token
            tokenizer.pad_token_id = tokenizer.eos_token_id
        
        model = AutoModel.from_pretrained(
            MODEL_NAME,
            revision=MODEL_REVISION,
            trust_remote_code=True,
            device_map="cuda",
            use_safetensors=True,
            pad_token_id=tokenizer.pad_token_id,
        )
        
        # Configure model's generation config to suppress warnings
        if hasattr(model, 'generation_config'):
            model.generation_config.pad_token_id = tokenizer.pad_token_id
            model.generation_config.eos_token_id = tokenizer.eos_token_id
            
    return tokenizer, model

@app.function(
    gpu="l40s",
    retries=3,
    volumes={MODEL_CACHE_PATH: model_cache},
    image=inference_image,
)
def parse_receipt(image: bytes) -> str:
    from tempfile import NamedTemporaryFile
    import warnings

    tokenizer, model = setup()

    with NamedTemporaryFile(delete=False, mode="wb+") as temp_img_file:
        temp_img_file.write(image)
        
        # Suppress specific warnings during inference
        with warnings.catch_warnings():
            warnings.filterwarnings("ignore", message=".*attention mask.*")
            warnings.filterwarnings("ignore", message=".*pad token.*")
            warnings.filterwarnings("ignore", message=".*seen_tokens.*")
            warnings.filterwarnings("ignore", message=".*get_max_cache.*")
            
            output = model.chat(tokenizer, temp_img_file.name, ocr_type="format")

    print("Result: ", output)
    return output

# Web endpoint for curl requests
@app.function(image=inference_image)
@modal.web_endpoint(method="POST")
def ocr_endpoint(request_data: dict):
    """
    OCR endpoint that accepts image URLs or base64 encoded images via POST request
    
    Usage:
    curl -X POST https://your-modal-url/ocr \
         -H "Content-Type: application/json" \
         -d '{"url": "https://example.com/image.jpg"}'
    
    Or:
    curl -X POST https://your-modal-url/ocr \
         -H "Content-Type: application/json" \
         -d '{"image": "base64_encoded_image_data"}'
    """
    try:
        # Check if URL is provided
        image_url = request_data.get("url")
        if image_url:
            import urllib.request
            with urllib.request.urlopen(image_url) as response:
                image_bytes = response.read()
        else:
            # Get base64 image data
            image_data = request_data.get("image")
            if not image_data:
                return {"error": "No image data or URL provided"}
            
            # Remove data URL prefix if present
            if image_data.startswith("data:image"):
                image_data = image_data.split(",")[1]
            
            # Decode base64 image
            image_bytes = base64.b64decode(image_data)
        
        # Process with OCR
        result = parse_receipt.remote(image_bytes)
        
        return {
            "success": True,
            "text": result
        }
        
    except Exception as e:
        return {
            "success": False,
            "error": str(e)
        }
