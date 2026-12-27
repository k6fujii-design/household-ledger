import json
import urllib.error
import urllib.request

from app.core.secrets import line_channel_access_token


class LinePushUnavailable(RuntimeError):
    pass


def line_text_message(text: str, quick_replies: list[str] | None = None) -> dict[str, object]:
    message: dict[str, object] = {"type": "text", "text": text[:5000]}
    if quick_replies:
        message["quickReply"] = {
            "items": [
                {
                    "type": "action",
                    "action": {"type": "message", "label": label[:20], "text": label},
                }
                for label in quick_replies[:13]
            ]
        }
    return message


def send_line_push(
    line_user_id: str, text: str, quick_replies: list[str] | None = None, *, retry_key: str | None = None,
) -> None:
    token = line_channel_access_token()
    if not token:
        raise LinePushUnavailable("LINE channel access token is not configured")

    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    if retry_key:
        headers["X-Line-Retry-Key"] = retry_key
    payload = {"to": line_user_id, "messages": [line_text_message(text, quick_replies)]}
    req = urllib.request.Request(
        "https://api.line.me/v2/bot/message/push",
        data=json.dumps(payload).encode("utf-8"),
        method="POST",
        headers=headers,
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as response:
            response.read()
    except urllib.error.HTTPError as error:
        if not (retry_key and error.code == 409 and error.headers and error.headers.get("x-line-accepted-request-id")):
            raise
