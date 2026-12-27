import re
import unicodedata

# Every word must be known. One unexpected word ("pero", "creo", "trámite")
# makes the answer unclear, so Ana Sofía asks again instead of guessing.
shared = set(
    "tengo la mi una licencia de conducir manejo manejar esta vigente "
    "todavia aun que claro i do have a license licence".split()
)
affirm = set("si claro supuesto correcto yes".split())
yes_words = shared | affirm | set("por asi es al dia gracias it is valid".split())
no_words = shared | set("no ninguna dont".split())
expired = set("vencida vencio expiro caduco caducada".split())
expired_words = expired | set("esta ya se me la mi licencia tengo".split())


def verify(answer):
    # Only for a direct, positive question about current validity.
    if "?" in answer:
        return "unclear"
    plain = unicodedata.normalize("NFKD", answer.lower())
    plain = "".join(c for c in plain if not unicodedata.combining(c))
    words = set(re.sub(r"[^\w\s]", "", plain.replace(",", " ")).split())
    if "no" in words and words <= no_words:
        return "no"
    if words & expired and words <= expired_words:
        return "no"
    if words <= yes_words and (words & affirm or {"tengo", "vigente"} <= words):
        return "yes"
    return "unclear"
