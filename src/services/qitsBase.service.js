import puppeteer from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";

puppeteer.use(StealthPlugin());

export class QitsBaseService {
  constructor() {
    this.browser = null;
    this.page = null;
  }

  /** Inicializa el navegador Puppeteer y configura la página principal. */
  async initBrowser() {
    this.browser = await puppeteer.launch({
      headless: false,
      defaultViewport: null,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--window-size=1920,1080",
      ],
    });
    this.page = await this.browser.newPage();
    await this.page.setDefaultNavigationTimeout(60000);
  }

  /**
   * Inicia sesión en QITS y espera a que el dashboard esté listo.
   * @param {string} url
   * @param {string} username
   * @param {string} password
   * @param {{ readySelector?: string|null, timeout?: number }} [options]
   */
  async login(
    url,
    username,
    password
  ) {
    if (!this.page) {
      throw new Error(
        "El navegador no ha sido inicializado. Llama a initBrowser() antes de login().",
      );
    }

    console.log("Navegando a QITS...");
    await this.page.goto(url, { waitUntil: "networkidle2" });

    await this.page.waitForSelector("input[name='username']");
    await this.page.type("input[name='username']", username, { delay: 50 });
    await this.page.type("input[name='password']", password, { delay: 50 });

    await this.page.waitForSelector("input[type='submit']", { visible: true });

    await Promise.all([
      this.page.click("input[type='submit']"),
      this.page.waitForNavigation({ waitUntil: "networkidle0" }),
    ]);

    console.log("Login exitoso. Esperando renderizado del dashboard...");
  }

  /** Espera a que finalice la navegación o transición de PrimeFaces. */
  async waitForPrimeFacesLoader() {
    try {
      await this.page
        .waitForNavigation({ waitUntil: "networkidle0", timeout: 3000 })
        .catch(() => null);
      // Si tienes identificada la clase del loader (ej. .ui-widget-overlay), la mejor práctica es:
      // await this.page.waitForSelector('.ui-widget-overlay', { hidden: true, timeout: 10000 });
    } catch (e) {
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  /** Cierra el navegador y limpia las referencias de sesión. */
  async closeBrowser() {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
      this.page = null;
    }
  }
}
