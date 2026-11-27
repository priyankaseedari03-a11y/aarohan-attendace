const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const { demoPasswords, upsertDemoUser } = require("../lib/demo-users");

function createConnection(existingUser) {
    const calls = [];
    return {
        calls,
        async execute(sql, params) {
            calls.push({ sql, params });
            if (sql.startsWith("SELECT id, role FROM users")) {
                return [existingUser ? [existingUser] : []];
            }
            return [{ affectedRows: 1 }];
        }
    };
}

test("demo Trainer account stores a bcrypt hash of the configured password", async () => {
    const connection = createConnection(null);
    await upsertDemoUser(connection, {
        username: "Registered Student",
        displayName: "Registered Student",
        role: "Trainer"
    });

    const insert = connection.calls.find(call => call.sql.startsWith("INSERT INTO users"));
    assert.ok(insert);
    assert.notEqual(insert.params[1], demoPasswords.Trainer);
    assert.equal(await bcrypt.compare(demoPasswords.Trainer, insert.params[1]), true);
    assert.equal(insert.params[0], "Registered Student");
    assert.equal(insert.params[3], "Trainer");
});

test("demo account setup refuses to change an existing user's role", async () => {
    const connection = createConnection({ id: 7, role: "Admin" });
    await assert.rejects(
        upsertDemoUser(connection, {
            username: "Same Name",
            displayName: "Same Name",
            role: "Trainer"
        }),
        { status: 409 }
    );
    assert.equal(connection.calls.some(call => call.sql.startsWith("UPDATE users")), false);
    assert.equal(connection.calls.some(call => call.sql.startsWith("INSERT INTO users")), false);
});
