import { Router } from "express";
import { scrapingQITS } from "../controllers/scraping/qitsScraping.js";
import { scrapingQITSV2, gestionDocumental } from "../controllers/qits.controller.js";

const router = Router();

router.post("/scraping-qits", scrapingQITS);
//NUEVA VERSION
router.post("/v2/scraping-qits", scrapingQITSV2);
router.post("/v2/gestion-documental", gestionDocumental);
//router.post("/scraping-qits-remove-files", scrapingQITSRemoveFiles);

export default router;
