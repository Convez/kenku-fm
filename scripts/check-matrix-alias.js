// Verifies the MatrixRTC LiveKit room alias derivation.
// Reference vector from lk-jwt-service helper.rs tests.
const { createHash } = require("crypto");

function livekitRoomAlias(matrixRoomId, slotId = "m.call#ROOM") {
  const slot = slotId === "m.call#ROOM" ? "m.call#room" : slotId;
  return createHash("sha256")
    .update(JSON.stringify([matrixRoomId, slot]))
    .digest("base64")
    .replace(/=+$/, "");
}

const cases = [
  {
    room: "!roomid:example.com",
    slot: "slot1234",
    want: "O8437W3+jmzMVjoIP3tNwbm+XxHQk2iKpOA7aqw3qSc",
  },
];

let failed = false;
for (const c of cases) {
  const got = livekitRoomAlias(c.room, c.slot);
  if (got !== c.want) {
    failed = true;
    console.error(`FAIL ${c.room} / ${c.slot}\n  got  ${got}\n  want ${c.want}`);
  } else {
    console.log(`ok   ${c.room} / ${c.slot} -> ${got}`);
  }
}
process.exit(failed ? 1 : 0);
