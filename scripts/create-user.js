require("dotenv").config();

const bcrypt = require("bcryptjs");
const mysql = require("mysql2/promise");
const readline = require("node:readline/promises");
const { stdin, stdout } = require("node:process");

async function main() {
    const rl = readline.createInterface({ input: stdin, output: stdout });
    const username = (await rl.question("Username: ")).trim();
    const displayName = (await rl.question("Display name: ")).trim();
    const role = (await rl.question("Role (Admin or Trainer): ")).trim();
    const password = await rl.question("Password (min 12 characters): ");
    rl.close();

    if (!username || !displayName || !["Admin", "Trainer"].includes(role) || password.length < 12) {
        throw new Error("Provide a username, display name, valid role, and password of at least 12 characters.");
    }

    const connection = await mysql.createConnection({
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT || 3306),
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME
    });

    try {
        const passwordHash = await bcrypt.hash(password, 12);
        await connection.execute(
            "INSERT INTO users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)",
            [username, passwordHash, displayName, role]
        );
        console.log(`Created ${role} account "${username}".`);
    } finally {
        await connection.end();
    }
}

main().catch(error => {
    console.error("Could not create user:", error.message);
    process.exitCode = 1;
});
