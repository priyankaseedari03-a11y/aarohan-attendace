const test = require("node:test");
const assert = require("node:assert/strict");
const { descriptorDistance, matchDescriptor } = require("../lib/face-matching");

test("face descriptor distance is zero for identical descriptors", () => {
    const descriptor = Array(128).fill(0.125);
    assert.equal(descriptorDistance(descriptor, descriptor), 0);
});

test("face descriptor distance ranks a closer candidate first", () => {
    const query = Array(128).fill(0);
    const close = Array(128).fill(0.01);
    const far = Array(128).fill(0.5);
    assert.ok(descriptorDistance(query, close) < descriptorDistance(query, far));
});

test("face matcher returns an identity only when the closest match is confident and distinct", () => {
    const query = Array(128).fill(0);
    const enrolled = { descriptor: Array(128).fill(0.01), studentId: "STU-1" };
    const other = { descriptor: Array(128).fill(0.5), studentId: "STU-2" };
    const result = matchDescriptor(query, [other, enrolled], 0.48);
    assert.equal(result.matched, true);
    assert.equal(result.item.studentId, "STU-1");
});

test("face matcher leaves unknown and ambiguous faces unmatched", () => {
    const query = Array(128).fill(0);
    assert.equal(
        matchDescriptor(query, [{ descriptor: Array(128).fill(0.5) }], 0.48).reason,
        "low_confidence"
    );
    const first = Array(128).fill(0);
    const second = Array(128).fill(0);
    first[0] = 0.1;
    second[0] = 0.12;
    assert.equal(
        matchDescriptor(query, [{ descriptor: first }, { descriptor: second }], 0.48).reason,
        "ambiguous"
    );
});
