import type { NextConfig } from "next";

// Exportação estática: o próprio servidor do addon entrega os arquivos, atrás da senha.
const config: NextConfig = { output: "export", basePath: "/admin" };

export default config;
