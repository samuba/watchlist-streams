import { DurableObject } from "cloudflare:workers";
import { createImporter } from "./importer.js";

export class ListImporter extends DurableObject {
  #importer() {
    return createImporter({
      storage: this.ctx.storage,
      db: this.env.DB,
      env: this.env,
    });
  }

  async fetch(request) {
    const body = await request.json().catch(() => ({}));
    const importer = this.#importer();
    if (body.action === "enqueue")
      return Response.json(
        await importer.enqueue(body.id, { reset: Boolean(body.reset) }),
      );
    if (body.action === "remove")
      return Response.json(await importer.remove(body.id));
    if (body.action === "status")
      return Response.json(await importer.status(body.id));
    return Response.json({ error: "Unknown action" }, { status: 400 });
  }

  async alarm() {
    await this.#importer().step();
  }
}
