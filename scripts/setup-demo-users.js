require("dotenv").config();

const mysql = require("mysql2/promise");
const readline = require("node:readline/promises");
const { stdin, stdout } = require("node:process");
const { upsertDemoUser, syncDemoTrainerUsers } = require("../lib/demo-users");

async function main() {
    const connection = await mysql.createConnection({
        host: process.env.DB_HOST || "127.0.0.1",
        port: Number(process.env.DB_PORT || 3306),
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME || "aarohan_attendance"
    });

    try {
        await connection.beginTransaction();
        const [admins] = await connection.execute(
            "SELECT username FROM users WHERE role = 'Admin' ORDER BY id LIMIT 1"
        );
        const existingUsername = admins[0]?.username || "";
        const rl = readline.createInterface({ input: stdin, output: stdout });
        const answer = await rl.question(
            `Admin registered name / username${existingUsername ? ` [${existingUsername}]` : ""}: `
        );
        rl.close();

        const adminUsername = answer.trim() || existingUsername;
        if (!adminUsername) {
            throw new Error("Enter the registered name to use as the Admin username.");
        }

        await upsertDemoUser(connection, {
            username: adminUsername,
            displayName: adminUsername,
            role: "Admin"
        });
        const trainerCount = await syncDemoTrainerUsers(connection);
        await connection.commit();
        console.log(`Admin account ready: ${adminUsername}`);
        console.log(`Trainer accounts synchronized for ${trainerCount} registered student name(s).`);
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        await connection.end();
    }
}

main().catch(error => {
    if (error.code === "ER_ACCESS_DENIED_ERROR") {
        console.error("MySQL rejected DB_USER/DB_PASSWORD. Check the local database account and grants.");
    } else {
        console.error("Could not set up demo accounts:", error.message);
    }
    process.exitCode = 1;
});
