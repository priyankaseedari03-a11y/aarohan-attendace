const bcrypt = require("bcryptjs");

const demoPasswords = Object.freeze({
    Admin: "admin@123",
    Trainer: "trainer@123"
});

async function upsertDemoUser(connection, { username, displayName, role, active = true }) {
    const cleanUsername = String(username || "").trim();
    const cleanDisplayName = String(displayName || "").trim();
    if (!cleanUsername || cleanUsername.length > 160 ||
        !cleanDisplayName || cleanDisplayName.length > 160 ||
        !Object.prototype.hasOwnProperty.call(demoPasswords, role)) {
        const error = new Error("Demo account requires a valid name and role.");
        error.status = 400;
        throw error;
    }

    const [existingUsers] = await connection.execute(
        "SELECT id, role FROM users WHERE username = ?",
        [cleanUsername]
    );
    const existing = existingUsers[0];
    if (existing && existing.role !== role) {
        const error = new Error(`The username "${cleanUsername}" is already assigned to the ${existing.role} role.`);
        error.status = 409;
        throw error;
    }

    const passwordHash = await bcrypt.hash(demoPasswords[role], 12);
    if (existing) {
        await connection.execute(
            `UPDATE users
             SET username = ?, password_hash = ?, display_name = ?, active = ?
             WHERE id = ?`,
            [cleanUsername, passwordHash, cleanDisplayName, Boolean(active), existing.id]
        );
        return;
    }

    await connection.execute(
        `INSERT INTO users (username, password_hash, display_name, role, active)
         VALUES (?, ?, ?, ?, ?)`,
        [cleanUsername, passwordHash, cleanDisplayName, role, Boolean(active)]
    );
}

async function syncDemoTrainerUsers(connection) {
    const [students] = await connection.execute(
        `SELECT student_name AS username, MAX(status = 'Active') AS active
         FROM students
         GROUP BY student_name
         ORDER BY student_name`
    );
    for (const student of students) {
        await upsertDemoUser(connection, {
            username: student.username,
            displayName: student.username,
            role: "Trainer",
            active: Boolean(student.active)
        });
    }
    return students.length;
}

async function syncTrainerActiveStatus(connection, studentName) {
    const [[result]] = await connection.execute(
        `SELECT COUNT(*) AS activeCount FROM students
         WHERE student_name = ? AND status = 'Active'`,
        [studentName]
    );
    await connection.execute(
        "UPDATE users SET active = ? WHERE username = ? AND role = 'Trainer'",
        [result.activeCount > 0, studentName]
    );
}

module.exports = {
    demoPasswords,
    upsertDemoUser,
    syncDemoTrainerUsers,
    syncTrainerActiveStatus
};
