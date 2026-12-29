"""The day reconcile's first look at a day's photos (modules/reconcile/server/models.ts): SigLIP2 so400m, on this
machine (the Apple GPU through PyTorch's MPS where there is one, else the CPU), sorts each small picture into the kind
of photo it is closest to: a meal, a receipt, a workout, a place, people, or something else. The labels are grouped by
kind. With all six kinds it told meal from not on 34 of 34 of the proof of concept's public test photos (21 December
2026), which say nothing of how well it tells the other five apart.

It reads one JSON object on stdin, {"model": "<the model's folder>", "images": ["<JPEG or PNG, base64>", ...]}, and
writes one on stdout, {"kinds": [["meal", "place"], ...]}, for each picture in their order its kind and the nearest
kind that is not a meal (what the photo is when the meal model finds no meal in it). Nothing is written anywhere else:
no picture, score or answer goes to a file or to stderr, and the model is read from its folder with the network off.

  <python with torch, transformers and pillow> -I photo_sort.py < request.json
"""
import base64, io, json, os, sys

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"

import torch  # noqa: E402
from PIL import Image  # noqa: E402
from transformers import AutoModel, AutoProcessor  # noqa: E402

LABELS = {
    "meal": ["a photo of a meal", "a photo of a dish of food on a plate", "a photo of a bowl of food",
             "a photo of a snack", "a photo of ingredients being chopped for cooking"],
    "receipt": ["a photo of a receipt or document", "a photo of a sign or menu board", "a photo of a ticket",
                "a photo of a screen with text"],
    "workout": ["a photo of a gym", "a photo of someone exercising", "a photo of a running track",
                "a photo of a bicycle"],
    "place": ["a photo of a street", "a photo of a landscape", "a photo of a park", "a photo of a room",
              "a photo of a kitchen", "a photo of a shop or supermarket shelf", "a photo of a building"],
    "people": ["a photo of people", "a selfie"],
    "other": ["a photo of a pet", "a photo of a desk or computer", "a photo of a plant", "a photo of a drink"],
}


def main():
    request = json.load(sys.stdin)
    device = "mps" if torch.backends.mps.is_available() else "cpu"
    dtype = torch.float16 if device == "mps" else torch.float32
    model = AutoModel.from_pretrained(request["model"], torch_dtype=dtype, local_files_only=True).to(device).eval()
    processor = AutoProcessor.from_pretrained(request["model"], local_files_only=True)
    texts = [text for texts in LABELS.values() for text in texts]
    kinds = [kind for kind, texts in LABELS.items() for _ in texts]
    with torch.no_grad():
        x = processor(text=texts, padding="max_length", max_length=64, truncation=True, return_tensors="pt").to(device)
        labels = model.get_text_features(**x)
        labels = torch.nn.functional.normalize(getattr(labels, "pooler_output", labels).float(), dim=-1)
        answers = []
        for b64 in request["images"]:
            image = Image.open(io.BytesIO(base64.b64decode(b64))).convert("RGB")
            x = processor(images=[image], return_tensors="pt").to(device)
            e = model.get_image_features(pixel_values=x["pixel_values"].to(dtype))
            e = torch.nn.functional.normalize(getattr(e, "pooler_output", e).float(), dim=-1)
            order = (e @ labels.T)[0].argsort(descending=True).tolist()
            best = kinds[order[0]]
            other = next(kinds[at] for at in order if kinds[at] != "meal")
            answers.append([best, other])
    json.dump({"kinds": answers}, sys.stdout)


if __name__ == "__main__":
    main()
