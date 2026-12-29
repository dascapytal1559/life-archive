// Hands a round's sealed logins (its own stdin: one JSON line each, {"site": ..., "sealed": "<base64>"}) to the round's
// bridge in this same container, at its loopback hand-over (roundBridge.ts's HANDOVER_PORT). Run by the gate, `docker
// exec -i`, as a round starts (signed-in-gate.sh), so the sealed logins go from the gate's input into the bridge's
// memory and touch no disk. Prints how many the bridge took. Plain TypeScript run by Node's own type stripping.

export {};

let said = "";
process.stdin.setEncoding("utf8");
for await (const chunk of process.stdin) said += chunk;
for (let i = 0; i < 50; i++) {
  try {
    const answer = await fetch(`http://127.0.0.1:${process.env.ROUND_HANDOVER_PORT ?? 8841}/handover`, { method: "POST", body: said });
    console.log(await answer.text());
    process.exit(answer.ok ? 0 : 1);
  } catch {
    await new Promise((done) => setTimeout(done, 100));
  }
}
console.error("the round's bridge did not take its logins");
process.exit(1);
