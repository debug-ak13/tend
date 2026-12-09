# Tend — ξεκίνα από εδώ

## Τι υπάρχει σε αυτόν τον φάκελο
- `CLAUDE.md`: το context και οι κανόνες του project. Το Claude Code το διαβάζει αυτόματα.
- `docs/MVP_PROMPTS.md`: οι τρεις ενότητες δουλειάς (Agent A, B, C) και το τελικό checklist.
- `KICKOFF_PROMPT.md`: το μήνυμα που επικολλάς στο Claude Code για να ξεκινήσει.

## Πώς ξεκινάς (2 λεπτά)
1. Άνοιξε το Claude Code στον φάκελο `C:\self\tend`: Code tab στο desktop app ή `cd C:\self\tend` και `claude` στο terminal.
2. Αν θέλεις να μη σε ρωτάει συνέχεια, διάλεξε εσύ στο Claude Code τη λειτουργία αδειών που προτιμάς (π.χ. auto mode ή accept edits).
3. Επικόλλησε όλο το περιεχόμενο του `KICKOFF_PROMPT.md` και πάτα Enter.

## Τι χρειάζεται από σένα αργότερα
- Δύο public repos στο GitHub: `tend` και `tend-demo-app`.
- Ένα fine-grained token μόνο για το `tend-demo-app` (Issues, Contents, Pull requests: read/write). Μπαίνει στο `.env` ως `TEND_GITHUB_TOKEN`, και `TEND_TARGET_REPO=<user>/tend-demo-app`.
- Κλειδί για μοντέλο (Anthropic) ή τοπικό Ollama.

## Χρονοδιάγραμμα
- Κυρ 13/12: MVP δουλεύει
- Δευ 14/12: deploy, README, video 2 λεπτών
- Τρι 15/12: υποβολή Letter of Intent
