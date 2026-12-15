import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "../locales/en/common.json";
import pt from "../locales/pt/common.json";

export const defaultNS = "common";
export const resources = {
  pt: { common: pt },
  en: { common: en },
} as const;

export const supportedLanguages = ["pt", "en"] as const;

void i18n.use(initReactI18next).init({
  resources,
  lng: "pt",
  fallbackLng: "en",
  defaultNS,
  interpolation: { escapeValue: false },
});

export default i18n;
