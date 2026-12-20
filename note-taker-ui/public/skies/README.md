# Skies

Noeis and Avlio share eight landscapes in five styles. Each has day, golden hour, night, rain and snow variants. Golden hour uses the unsuffixed WebP. Avlio also uses animation masks. Noeis follows the local clock unless the reader turns on Local weather, which uses approximate coordinates and Open-Meteo.

The Painted style (`base`) uses original compositions generated with OpenAI
ImageGen in December 2026. Each time and weather variant uses its own
scene’s golden-hour painting as a reference. The other four styles retain
the earlier Avlio assets. Their original sources still need verification.

See `docs/painted-skies-2026-12-19.md` for the design and checks.

The matching `<style>-mask.png` files come from Avlio. The red channel marks visible sky for distant rain and snow. Keep them paired with their paintings when updating artwork.
