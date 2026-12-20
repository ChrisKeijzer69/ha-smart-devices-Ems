"""Constanten voor Smart Devices EMS."""

from datetime import timedelta

DOMAIN = "smart_devices_ems"

CONF_SLEUTEL = "sleutel"
CONF_ADRES = "adres"

STANDAARD_ADRES = "https://portal.ems.smart-devices.online"
STATUS_PAD = "/api/apparaat/status?weer=1"

# De portal ververst per halve minuut; vaker vragen heeft geen zin.
SCAN_INTERVAL = timedelta(seconds=30)

VERSIE = "0.5.0"          # gelijk houden met manifest.json
# De dashboardkaarten in www/: het huis, en het scherm voor een Google Nest Hub
# (dat de huiskaart gebruikt voor zijn weergave "huis").
KAART_BESTANDEN = ("smart-devices-ems-huis.js", "smart-devices-ems-hub.js")
KAART_URLS = tuple(f"/{DOMAIN}/{b}" for b in KAART_BESTANDEN)
# Het 3D-huis (met Three.js, ruim 500 kB): de huiskaart laadt het zelf, dus geen dashboardbron.
# Gemaakt bestand, niet met de hand wijzigen: portal/frontend/scripts/bundel_ha.mjs in de EMS-repo.
KAART_EXTRA = ("smart-devices-ems-huis3d.js",)
