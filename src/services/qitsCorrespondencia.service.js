import { join } from "node:path";
import { existsSync } from "node:fs";
import { QitsBaseService } from "./qitsBase.service.js";
import { URL_TEST_GESTION_DOCUMENTAL, USER_TEST_QITS_POPAYAN, PASSWORD_TEST_QITS_POPAYAN, QITS_FILES_PATH, URL_PROD_GESTION_DOCUMENTAL, USER_PROD_QITS, PASSWORD_PROD_QITS } from "../config/config.js";
import { logEvent } from "../utils/logger.js";

export class QitsCorrespondenciaService extends QitsBaseService {
    /**
     * Ejecuta el flujo de correspondencia autenticándose previamente en QITS.
     * @param {{ url: string, username: string, password: string }} credentials
     */

    async runProcessGD(data) {
        try {
            await this.initBrowser();
            await this.login(URL_PROD_GESTION_DOCUMENTAL, USER_PROD_QITS, PASSWORD_PROD_QITS);
            const counts = await this.insertDataQ(data);
            return { counts };
        } catch (error) {
            throw error;
        }
    }
    async insertDataQ(data) {
        const counts = {
            successfully: 0,
            error: 0,
            notFound: 0,
            notFoundStatus: 0,
            notFoundFile: 0,
            alreadyFile: 0,
            userNotMatch: 0,
        };

        console.log('URL actual:', this.page.url());

        const link = this.page.locator('ul.accesoModulos li > a[href*="/qxgestiondocumental"]');
        await link.wait({ timeout: 15000 });

        await Promise.all([
            this.page.waitForNavigation({ waitUntil: 'networkidle2' }),
            link.click(),
        ]);

        const anexoLink = this.page.locator('a[id="menuPPGestionDocumental:linkCargaAnexoCorrespondencia"]');

        await anexoLink.wait({ timeout: 15000 });

        await Promise.all([
            this.page.waitForNavigation({ waitUntil: 'networkidle2' }),
            anexoLink.click(),
        ]);

        const triggerSelector = '[id="formCargaArchivo:selectCriterioBusqueda"] .ui-selectonemenu-trigger';
        await this.page.waitForSelector(triggerSelector, { visible: true, timeout: 15000 });
        await this.page.click(triggerSelector);

        const panelSelector = '[id="formCargaArchivo:selectCriterioBusqueda_panel"] li.ui-selectonemenu-item';
        await this.page.waitForSelector(panelSelector, { visible: true, timeout: 10000 });

        const clicked = await this.page.evaluate((selector) => {
            const items = Array.from(document.querySelectorAll(selector));
            const target = items.find((el) => el.textContent && el.textContent.includes('Nro. guía'));
            if (!target) return false;
            target.click();
            return true;
        }, panelSelector);

        if (!clicked) {
            throw new Error('No se encontró la opción "Nro. guía" en la lista desplegable');
        }

        for (const item of data) {
            try {
                const inputSelector = "#formCargaArchivo\\:nroGuia";
                const btnConsultar = "#formCargaArchivo\\:j_idt310";
                const tableBodySelector = "#formCargaArchivo\\:infoExpediente_data";
                const rowSelector = `${tableBodySelector} > tr[data-ri]:not(.ui-datatable-empty-message)`;
                const emptyRowSelector = `${tableBodySelector} > tr.ui-datatable-empty-message`;

                await this.page.waitForSelector(inputSelector, {
                    visible: true,
                    timeout: 10000,
                });

                const previousSignature = await this.page.evaluate((selector) => {
                    const rows = Array.from(document.querySelectorAll(selector));
                    return rows.map((tr) => tr.innerText.trim()).join("|");
                }, rowSelector);

                await this.page.click(inputSelector, { clickCount: 3 });
                await this.page.keyboard.press("Backspace");
                await this.page.type(inputSelector, String(item.NRO_EXPEDIENTE));
                await this.page.click(btnConsultar);

                await this.page
                    .waitForFunction(
                        ({ rowSel, emptySel, prevSig }) => {
                            const emptyRow = document.querySelector(emptySel);
                            if (emptyRow) return true;

                            const currentRows = Array.from(document.querySelectorAll(rowSel));
                            const currentSig = currentRows.map((tr) => tr.innerText.trim()).join("|");
                            return currentSig !== prevSig;
                        },
                        { timeout: 10000 },
                        { rowSel: rowSelector, emptySel: emptyRowSelector, prevSig: previousSignature }
                    )
                    .catch(() => null);

                await new Promise((resolve) => setTimeout(resolve, 1200));

                const hasEmptyMessage = await this.page.$(emptyRowSelector);
                const rowsData = await this.page.evaluate((selector) => {
                    const rows = Array.from(document.querySelectorAll(selector));
                    return rows.map((tr, index) => {
                        const cells = Array.from(tr.querySelectorAll('td[role="gridcell"]'));
                        return {
                            index,
                            dataRi: tr.getAttribute("data-ri"),
                            nroDocumento: cells[0]?.textContent?.trim() || "",
                            guia: cells[1]?.textContent?.trim() || "",
                            fechaRespuesta: cells[2]?.textContent?.trim() || "",
                            direccion: cells[3]?.textContent?.trim() || "",
                        };
                    });
                }, rowSelector);

                if (hasEmptyMessage || rowsData.length === 0) {
                    console.log(`No se encontró info para el expediente ${item.NRO_EXPEDIENTE}`);
                    counts.notFound++;
                    await logEvent(
                        "notFound",
                        `No se encontró información para el expediente ${item.NRO_EXPEDIENTE}`
                    );
                    continue;
                }

                const targetDoc = String(item.NRO_DOCUMENTO).trim();
                // Cambia item.GUIA por el nombre real de la propiedad de guía en tu objeto `item`
                const targetGuia = String(item.NRO_EXPEDIENTE ?? "").trim();

                const matchedRow = rowsData.find(
                    (row) => row.nroDocumento === targetDoc && row.guia === targetGuia
                );

                if (!matchedRow) {
                    console.log(
                        `No hubo coincidencia exacta de documento (${targetDoc}) y guía (${targetGuia}) en la tabla.`
                    );
                    counts.notFound++;
                    await logEvent(
                        "notFound",
                        `Sin coincidencia de documento ${targetDoc} y guía ${targetGuia}`
                    );
                    continue;
                }

                // Hacer clic en la fila exacta usando data-ri (o index)
                const targetRowSelector = `${tableBodySelector} > tr[data-ri="${matchedRow.dataRi}"]`;
                await this.page.waitForSelector(targetRowSelector, { visible: true, timeout: 8000 });
                await this.page.click(targetRowSelector);

                // Pequeña pausa por si el clic dispara selección Ajax o habilita botones/formularios
                // Esperar brevemente por si la selección de la fila renderiza la tabla de anexos ya cargados
                await new Promise((resolve) => setTimeout(resolve, 700));

                const anexosBodySelector = "#formCargaArchivo\\:j_idt335_data";
                const anexosRowSelector = `${anexosBodySelector} > tr[data-ri]:not(.ui-datatable-empty-message)`;

                const hasAnexosTable = await this.page.$(anexosBodySelector);

                if (hasAnexosTable) {
                    const anexosRows = await this.page.evaluate((selector) => {
                        const rows = Array.from(document.querySelectorAll(selector));
                        return rows.map((tr) => {
                            const cells = Array.from(tr.querySelectorAll('td[role="gridcell"]'));
                            return {
                                nombreArchivo: cells[0]?.textContent?.trim() || "",
                                descripcion: cells[1]?.textContent?.trim() || "",
                                fechaCarga: cells[2]?.textContent?.trim() || "",
                            };
                        });
                    }, anexosRowSelector);
                    
                    const targetExpediente = String(item.NRO_EXPEDIENTE).trim();

                    // Compara exacto o con coincidencia si la descripción incluye extensión o texto adicional
                    const yaExisteEnAnexos = anexosRows.some((row) => {
                        const desc = row.descripcion.trim();
                        return desc === targetExpediente || desc.includes(targetExpediente);
                    });

                    if (yaExisteEnAnexos) {
                        const msg = `El documento ${targetExpediente} ya figura en la tabla de anexos cargados.`;
                        console.warn(msg);
                        counts.alreadyFile++;
                        await logEvent("alreadyFile", msg);
                        continue;
                    }
                }

                const fileInputSelector = "#formCargaArchivo\\:fileUploadAnexos_input";

                // Esperar a que exista el input tras seleccionar la fila
                const fileInput = await this.page
                    .waitForSelector(fileInputSelector, { timeout: 8000 })
                    .catch(() => null);

                const isInputDisabled = fileInput
                    ? await this.page.$eval(fileInputSelector, (el) => {
                        const container = el.closest(".ui-fileupload");
                        return Boolean(
                            el.disabled ||
                            container?.classList.contains("ui-state-disabled")
                        );
                    })
                    : true;

                if (!fileInput || isInputDisabled) {
                    counts.notFoundStatus++;
                    await logEvent(
                        "notFoundStatus",
                        `No se encontró el input para el expediente ${item.NRO_EXPEDIENTE}`
                    );
                    continue;
                }

                const docName = String(item.NRO_EXPEDIENTE).trim();
                const pathFile = join(QITS_FILES_PATH, `${docName}.PDF`);
                console.log(pathFile)

                if (!existsSync(pathFile)) {
                    counts.notFoundFile++;
                    await logEvent(
                        "notFoundFile",
                        `No se encontró el archivo físico para el expediente ${item.NRO_EXPEDIENTE}`
                    );
                    continue;
                }

                // Subir y confirmar
                await fileInput.uploadFile(pathFile);

                const uploadBtnSelector = ".ui-fileupload-upload:not([disabled])";
                await this.page.waitForSelector(uploadBtnSelector, {
                    visible: true,
                    timeout: 10000,
                });
                await this.page.click(uploadBtnSelector);

                await this.waitForPrimeFacesLoader();

                counts.successfully++;
                await logEvent(
                    "successfully",
                    `Archivo cargado correctamente para el expediente ${item.NRO_EXPEDIENTE}`
                );

            } catch (error) {
                console.error(`Error procesando expediente ${item?.NRO_EXPEDIENTE}:`, error);
                counts.error++;
            }
        }

        return counts;
    }

    async loginCorrespondencia({ url, username, password }) {
        try {
            await this.initBrowser();
            await this.login(url, username, password);
            // TODO: lógica de correspondencia
        } finally {
            await this.closeBrowser();
        }
    }
}

export default new QitsCorrespondenciaService();