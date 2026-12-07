const popupTimeoutMs = 60_000;

const translations = {
  en: {
    title: "Guest Wi-Fi",
    prompt: "Scan with your phone’s camera to join.",
    close: "Close",
    loading: "Loading QR code…",
    unavailable: "Guest Wi-Fi QR code is unavailable.",
    alt: "QR code to join guest Wi-Fi",
  },
  it: {
    title: "Wi-Fi ospiti",
    prompt: "Inquadra il codice con la fotocamera del telefono per connetterti.",
    close: "Chiudi",
    loading: "Caricamento codice QR…",
    unavailable: "Il codice QR del Wi-Fi ospiti non è disponibile.",
    alt: "Codice QR per connettersi al Wi-Fi ospiti",
  },
};

class OrbitGuestWifi extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        [hidden] { display: none; }
        button {
          min-height: 48px; padding: 0 16px; border-radius: 12px;
          border: 1px solid var(--divider-color, #777);
          background: var(--card-background-color, #202020);
          color: var(--primary-text-color, #fff);
          font: 600 14px system-ui, sans-serif; cursor: pointer;
          touch-action: manipulation;
        }
        button:focus-visible { outline: 3px solid var(--primary-color, #03a9f4); outline-offset: 3px; }
        #open {
          box-sizing: border-box; width: 120px; height: 72px; padding: 0;
          border: 0; border-radius: 18px; background: transparent;
        }
        #open img {
          display: block; width: 100%; height: 100%; object-fit: contain;
          filter: drop-shadow(0 0 4px rgb(255 255 255 / 45%));
        }
        dialog {
          box-sizing: border-box; width: min(440px, calc(100vw - 32px));
          max-height: calc(100% - 24px); padding: 20px; border-radius: 16px;
          border: 1px solid var(--divider-color, #777); white-space: normal;
          background: var(--card-background-color, #202020);
          color: var(--primary-text-color, #fff); text-align: center;
        }
        dialog::backdrop { background: rgb(0 0 0 / 65%); }
        h2 { margin: 0; font-size: 22px; }
        p { margin: 10px 0; }
        dialog img { width: min(100%, 340px, 55vh); height: auto; margin: 0 auto 12px; image-rendering: pixelated; }
      </style>
      <button id="open" type="button" aria-haspopup="dialog" hidden>
        <img src="/orbit-guest-wifi/wifi-logo.svg" width="120" height="72" alt="">
      </button>
      <dialog aria-labelledby="wifi-title">
        <h2 id="wifi-title"></h2>
        <p id="prompt" hidden></p>
        <p id="status" role="status" hidden></p>
        <img hidden>
        <div><button id="close" type="button" autofocus></button></div>
      </dialog>`;

    this.openButton = root.querySelector("#open");
    this.dialog = root.querySelector("dialog");
    this.image = this.dialog.querySelector("img");
    this.status = root.querySelector("#status");
    this.prompt = root.querySelector("#prompt");
    this.openButton.addEventListener("click", () => this.open());
    root.querySelector("#close").addEventListener("click", () => this.dialog.close());
    this.dialog.addEventListener("click", (event) => {
      // The backdrop targets the dialog, as do clicks on its padding.
      if (event.target !== this.dialog) return;
      const { left, right, top, bottom } = this.dialog.getBoundingClientRect();
      if (event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom) {
        this.dialog.close();
      }
    });
    this.dialog.addEventListener("close", () => {
      if (this.dialog.open) return;
      window.clearTimeout(this.closeTimer);
      this.clearImage();
    });
    this.image.addEventListener("error", () => {
      if (this.imageUrl) {
        this.clearImage();
        this.showStatus(this.text.unavailable);
      }
    });
    root.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") event.stopPropagation();
    });
  }

  setConfig() {}

  set hass(hass) {
    this.homeAssistant = hass;
    this.openButton.hidden = hass?.user?.name !== "Orbit";
    if (this.openButton.hidden && this.dialog.open) this.dialog.close();

    const language = hass?.locale?.language || hass?.language || "en";
    const text = translations[language.toLowerCase().split("-")[0]] || translations.en;
    if (this.text === text) return;
    this.text = text;
    this.openButton.setAttribute("aria-label", text.title);
    this.openButton.title = text.title;
    this.shadowRoot.querySelector("#wifi-title").textContent = text.title;
    this.shadowRoot.querySelector("#close").textContent = text.close;
    this.prompt.textContent = text.prompt;
    this.image.alt = text.alt;
  }

  async open() {
    if (this.openButton.hidden || this.dialog.open) return;
    this.clearImage();
    this.dialog.showModal();
    window.clearTimeout(this.closeTimer);
    this.closeTimer = window.setTimeout(() => this.dialog.close(), popupTimeoutMs);
    this.showStatus(this.text.loading);
    const request = new AbortController();
    this.request = request;

    try {
      const response = await this.homeAssistant.fetchWithAuth("/api/orbit_guest_wifi/qr", {
        method: "POST",
        cache: "no-store",
        signal: request.signal,
      });
      if (!response.ok || response.headers.get("content-type") !== "image/png") {
        throw new Error("QR image unavailable");
      }
      const png = await response.blob();
      if (!this.dialog.open || request.signal.aborted) return;
      this.imageUrl = URL.createObjectURL(png);
      this.image.src = this.imageUrl;
      this.image.hidden = false;
      this.prompt.hidden = false;
      this.status.hidden = true;
    } catch {
      if (this.dialog.open && !request.signal.aborted) this.showStatus(this.text.unavailable);
    }
  }

  showStatus(message) {
    this.status.textContent = message;
    this.status.hidden = false;
  }

  clearImage() {
    this.request?.abort();
    this.request = undefined;
    if (this.imageUrl) URL.revokeObjectURL(this.imageUrl);
    this.imageUrl = undefined;
    this.image.removeAttribute("src");
    this.image.hidden = true;
    this.prompt.hidden = true;
  }

  disconnectedCallback() {
    window.clearTimeout(this.closeTimer);
    this.dialog.close();
    this.clearImage();
  }
}

customElements.define("orbit-guest-wifi", OrbitGuestWifi);
