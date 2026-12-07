"""Serve the guest Wi-Fi QR image to the Orbit kiosk account."""

from pathlib import Path

from aiohttp import web

from homeassistant.components.http import KEY_HASS_USER, HomeAssistantView, StaticPathConfig
from homeassistant.core import HomeAssistant
from homeassistant.helpers.http import KEY_HASS
from homeassistant.helpers.typing import ConfigType

QR_IMAGE = Path("/run/secrets/homeassistant/guest-wifi/qr.png")
NO_STORE = {"Cache-Control": "no-store"}


class GuestWifiQrView(HomeAssistantView):
    """Return the mounted PNG on a bearer-authenticated request."""

    url = "/api/orbit_guest_wifi/qr"
    name = "api:orbit_guest_wifi:qr"
    requires_auth = True

    # Home Assistant accepts signed URLs for GET and HEAD. POST uses the
    # frontend's bearer token and keeps credentials out of the URL.
    async def post(self, request: web.Request) -> web.Response:
        """Read the current Secret projection after checking the kiosk account."""
        if request[KEY_HASS_USER].name != "Orbit":
            raise web.HTTPForbidden(headers=NO_STORE)

        try:
            png = await request.app[KEY_HASS].async_add_executor_job(QR_IMAGE.read_bytes)
        except FileNotFoundError as err:
            raise web.HTTPNotFound(headers=NO_STORE) from err

        return web.Response(body=png, content_type="image/png", headers=NO_STORE)


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register the card assets and the protected image endpoint."""
    asset_dir = Path(__file__).parent
    await hass.http.async_register_static_paths(
        [
            StaticPathConfig(f"/orbit-guest-wifi/{name}", str(asset_dir / name), False)
            for name in ("card.js", "wifi-logo.svg")
        ]
    )
    hass.http.register_view(GuestWifiQrView)
    return True
