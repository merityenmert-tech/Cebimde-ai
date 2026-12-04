/* ============================================================
   Cebimde AI — WebLLM arka plan işçisi
   Model, ana sayfayı kilitlemeden bu işçide çalışır.
   ============================================================ */
import { WebWorkerMLCEngineHandler } from "./vendor/webllm.js";

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = function (msg) {
  handler.onmessage(msg);
};
