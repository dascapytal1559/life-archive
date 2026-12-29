// A request of the module's command that the archive's server answers only once its work is done: a pass waits for its
// models' turn (up to three hours each) and for any pass before it, and Node's fetch gives up on an answer whose headers
// have not come in five minutes. Asked with Node's own client, which sets no limit; the server that stops ends it.

import { request as plainRequest } from "node:http";
import { request as secureRequest } from "node:https";

/** POSTs `body` as JSON to `url`, waiting as long as the answer takes. */
export function post(url: string, body: unknown): Promise<{ readonly status: number; readonly json: unknown }> {
  return new Promise((resolve, reject) => {
    const request = new URL(url).protocol === "https:" ? secureRequest : plainRequest;
    const asked = request(url, { method: "POST", headers: { "content-type": "application/json" } }, (answer) => {
      let text = "";
      answer.setEncoding("utf8").on("data", (chunk: string) => (text += chunk));
      answer.on("error", reject);
      answer.on("end", () => {
        try {
          resolve({ status: answer.statusCode!, json: JSON.parse(text) as unknown });
        } catch {
          reject(new Error(`the server answered ${answer.statusCode}, and no JSON`));
        }
      });
    });
    asked.on("error", reject);
    asked.end(JSON.stringify(body));
  });
}
