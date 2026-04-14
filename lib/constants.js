export const DEFAULT_EVENT = {
  name: "Preguntas en Vivo | VCF Latam",
  description: "Mandá y votá las preguntas más valiosas para la entrevista de VCF Latam."
};

export const MODERATOR_TOKEN = process.env.MODERATOR_TOKEN || "letmein";
export const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || "").trim().replace(/\/$/, "");
