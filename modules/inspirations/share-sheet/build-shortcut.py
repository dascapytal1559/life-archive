#!/usr/bin/env python3 -I
"""Builds the Inspire shortcut (an unsigned .shortcut plist) for the iPhone's share sheet; sign.sh signs it.

Share a link, some text or a picture to it, say or type a line about it, done: it posts the shared thing and the
words to the life archive's capture route over the tailnet and shows "Saved #42 (new): …" as a notification, or the
archive's error in an alert. The actions, in order:

  1. Get URLs from Shortcut Input           -> URLs    (empty for a picture)
  2. Get Images from Shortcut Input         -> Images  (empty for a link or text)
  3. Ask for Input (text; the keyboard's microphone dictates)  -> Words
  4. Get Contents of URL: POST .../capture, a form with link=URLs, text=Shortcut Input, caption=Words,
     origin=share-sheet, file=Images       -> Answer (the route's JSON)
  5. Get Dictionary Value "message" of Answer -> Message
  6. If Message has any value: Show Notification Message
     Otherwise: Get Dictionary Value "error" of Answer -> Error; Show Alert "Not saved" Error
  A request that fails outright (no tailnet, the server down) stops the shortcut with its own error alert.

Run: python3 -I build-shortcut.py <capture URL>   (writes Inspire.unsigned.shortcut beside this script)
"""

import plistlib
import sys
import uuid
from pathlib import Path

if len(sys.argv) != 2 or not sys.argv[1].startswith(("https://", "http://")):
    sys.exit("Give the address of the archive's capture route, as the phone reaches it: https://<host>/life-archive/api/inspirations/capture")
CAPTURE_URL = sys.argv[1]

URLS, IMAGES, WORDS, ANSWER, MESSAGE, ERROR = (str(uuid.uuid4()).upper() for _ in range(6))
GROUP = str(uuid.uuid4()).upper()


def output(uuid_, name):
    """A reference to an action's output, as a text token attachment."""
    return {"Value": {"OutputUUID": uuid_, "OutputName": name, "Type": "ActionOutput"}, "WFSerializationType": "WFTextTokenAttachment"}


def shortcut_input():
    return {"Value": {"Type": "ExtensionInput"}, "WFSerializationType": "WFTextTokenAttachment"}


def text(value):
    """A plain text parameter."""
    return {"Value": {"string": value, "attachmentsByRange": {}}, "WFSerializationType": "WFTextTokenString"}


def token_text(attachment):
    """A text parameter that is one variable, whole."""
    return {"Value": {"string": "￼", "attachmentsByRange": {"{0, 1}": attachment["Value"]}}, "WFSerializationType": "WFTextTokenString"}


def action(identifier, **parameters):
    return {"WFWorkflowActionIdentifier": identifier, "WFWorkflowActionParameters": parameters}


def form_field(key, value, kind=0):
    """A field of the form body: kind 0 is text, 5 a file."""
    return {"WFItemType": kind, "WFKey": text(key), "WFValue": value}


actions = [
    action("is.workflow.actions.detect.link", WFInput=shortcut_input(), UUID=URLS, CustomOutputName="URLs"),
    action("is.workflow.actions.detect.images", WFInput=shortcut_input(), UUID=IMAGES, CustomOutputName="Images"),
    action("is.workflow.actions.ask", WFAskActionPrompt="Your words about it (speak or type)", WFInputType="Text", WFAllowsMultilineText=True, UUID=WORDS, CustomOutputName="Words"),
    action(
        "is.workflow.actions.downloadurl",
        WFURL=CAPTURE_URL,
        WFHTTPMethod="POST",
        WFHTTPBodyType="Form",
        ShowHeaders=False,
        WFFormValues={
            "Value": {
                "WFDictionaryFieldValueItems": [
                    form_field("link", token_text(output(URLS, "URLs"))),
                    form_field("text", token_text(shortcut_input())),
                    form_field("caption", token_text(output(WORDS, "Words"))),
                    form_field("origin", text("share-sheet")),
                    form_field("file", output(IMAGES, "Images"), kind=5),
                ]
            },
            "WFSerializationType": "WFDictionaryFieldValue",
        },
        UUID=ANSWER,
        CustomOutputName="Answer",
    ),
    action("is.workflow.actions.getvalueforkey", WFInput=output(ANSWER, "Answer"), WFDictionaryKey="message", WFGetDictionaryValueType="Value", UUID=MESSAGE, CustomOutputName="Message"),
    action(
        "is.workflow.actions.conditional",
        WFInput={"Type": "Variable", "Variable": output(MESSAGE, "Message")},
        WFCondition=100,  # has any value
        WFControlFlowMode=0,
        GroupingIdentifier=GROUP,
    ),
    action("is.workflow.actions.notification", WFNotificationActionBody=token_text(output(MESSAGE, "Message")), WFNotificationActionSound=True),
    action("is.workflow.actions.conditional", WFControlFlowMode=1, GroupingIdentifier=GROUP),
    action("is.workflow.actions.getvalueforkey", WFInput=output(ANSWER, "Answer"), WFDictionaryKey="error", WFGetDictionaryValueType="Value", UUID=ERROR, CustomOutputName="Error"),
    action("is.workflow.actions.alert", WFAlertActionTitle="Not saved", WFAlertActionMessage=token_text(output(ERROR, "Error")), WFAlertActionCancelButtonShown=False),
    action("is.workflow.actions.conditional", WFControlFlowMode=2, GroupingIdentifier=GROUP, UUID=str(uuid.uuid4()).upper()),
]

workflow = {
    "WFWorkflowActions": actions,
    "WFWorkflowClientVersion": "2607.0.3",
    "WFWorkflowMinimumClientVersion": 900,
    "WFWorkflowMinimumClientVersionString": "900",
    "WFWorkflowIcon": {"WFWorkflowIconStartColor": 2071128575, "WFWorkflowIconGlyphNumber": 59511},
    "WFWorkflowImportQuestions": [],
    "WFWorkflowTypes": ["ActionExtension"],
    "WFWorkflowInputContentItemClasses": [
        "WFURLContentItem",
        "WFStringContentItem",
        "WFImageContentItem",
        "WFArticleContentItem",
        "WFSafariWebPageContentItem",
        "WFRichTextContentItem",
    ],
    "WFWorkflowHasShortcutInputVariables": True,
    "WFWorkflowHasOutputFallback": False,
    "WFWorkflowOutputContentItemClasses": [],
    "WFWorkflowNoInputBehavior": {"Name": "WFWorkflowNoInputBehaviorAskForInput", "Parameters": {"ItemClass": "WFURLContentItem"}},
}

out = Path(__file__).resolve().parent / "Inspire.unsigned.shortcut"
with open(out, "wb") as f:
    plistlib.dump(workflow, f, fmt=plistlib.FMT_BINARY)
print(f"wrote {out} ({len(actions)} actions, posting to {CAPTURE_URL})")
