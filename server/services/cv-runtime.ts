import "server-only";

import { cache } from "react";
import { connection } from "next/server";

import { LlmCvExtractor } from "@/server/cv/cv-extractor";
import { isDatabaseConfigured } from "@/server/db/client";
import { runTransaction } from "@/server/db/transaction";
import type { CvExtractor } from "@/server/domain/cv";
import { readLlmEnv } from "@/server/llm/llm-env";
import { getLlm } from "@/server/llm/llm-runtime";
import { ragPublishListener } from "@/server/rag/rag-runtime";
import { MongoCvVersionRepository } from "@/server/repositories/cv-version-repository";
import { VercelBlobStore } from "@/server/storage/vercel-blob-store";
import { CvService, type CvUploadInput } from "@/server/services/cv-service";

const CV_VERSION_LIST_LIMIT = 50;

const cvExtractor: CvExtractor = {
  extract(pdf, filename) {
    const llm = getLlm();
    return new LlmCvExtractor(
      llm.client,
      llm.env.LLM_EXTRACT_MODEL,
      llm.env.LLM_PDF_ENGINE,
      llm.env.EXTRACTION_MAX_TOKENS,
    ).extract(pdf, filename);
  },
};

const cvService = new CvService(
  new MongoCvVersionRepository(),
  new VercelBlobStore(),
  cvExtractor,
  runTransaction,
  () => new Date(),
  [ragPublishListener],
);

export function isBlobConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

export function isExtractionConfigured(): boolean {
  return readLlmEnv() !== null;
}

export const listCvVersions = cache(async () => {
  await connection();
  return cvService.list(CV_VERSION_LIST_LIMIT);
});

export function registerCvUpload(input: CvUploadInput) {
  return cvService.registerUpload(input);
}

export function runExtraction(versionId: string): Promise<void> {
  return cvService.runExtraction(versionId);
}

// Shared by the home page and its metadata. Without a database there is nothing
// to show, and the page renders its "coming soon" state instead of failing.
export const getPublishedCv = cache(async () => {
  await connection();
  if (!isDatabaseConfigured()) return null;
  return cvService.getPublishedData();
});

// Project pages read from the published CV, so they appear and change with each publish.
export const getPublishedProject = cache(async (id: string) => {
  const cv = await getPublishedCv();
  const project = cv?.projects.find((item) => item.id === id);
  return cv && project ? { profile: cv.profile, project } : null;
});

export const getCvVersion = cache(async (id: string) => {
  await connection();
  return cvService.get(id);
});

export function saveCvDraft(id: string, input: unknown, expectedUpdatedAt: string) {
  return cvService.saveDraft(id, input, expectedUpdatedAt);
}

export function publishCv(id: string) {
  return cvService.publish(id);
}

export function duplicateCvAsDraft(id: string) {
  return cvService.duplicateAsDraft(id);
}

export function deleteCvDraft(id: string) {
  return cvService.deleteDraft(id);
}

export function openCvPdf(id: string) {
  return cvService.openPdf(id);
}

// Public, so no session. Without a database nothing can be published.
export function openPublishedCvPdf() {
  if (!isDatabaseConfigured()) return Promise.resolve(null);
  return cvService.openPublishedPdf();
}

export { CvError } from "@/server/domain/cv";
export { InvalidCvError } from "@/server/services/cv-service";
