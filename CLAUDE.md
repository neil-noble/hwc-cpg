# Healthwatch Clinics — Crown Prince online CPG
Load state.yaml first. Build: python tools/parse_cpg.py; python tools/prep_media.py; node tools/build.js
source/, work/, private/ hold readable clinical content and the password: never commit or publish them; only docs/ (encrypted) is published.
Content comes only from the HWC source documents: never add or reword clinical content (doses, indications).
