require("dotenv").config();

const crypto = require("node:crypto");
const path = require("node:path");
const express = require("express");
const session = require("express-session");
const rateLimit = require("express-rate-limit");
const helmet = require("helmet");
const bcrypt = require("bcryptjs");
const mysql = require("mysql2/promise");
const { matchDescriptor } = require("./lib/face-matching");
const {
    upsertDemoUser,
    syncDemoTrainerUsers,
    syncTrainerActiveStatus
} = require("./lib/demo-users");

const app = express();
const port = Number(process.env.PORT || 3000);
const encryptionKey = Buffer.from(process.env.BIOMETRIC_ENCRYPTION_KEY || "", "base64");
const faceThreshold = Number(process.env.FACE_MATCH_THRESHOLD || 0.48);
const database = mysql.createPool({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || "aarohan_attendance",
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    dateStrings: true,
    timezone: "Z"
});

if (!process.env.SESSION_SECRET || encryptionKey.length !== 32) {
    throw new Error("Set SESSION_SECRET and a base64 BIOMETRIC_ENCRYPTION_KEY containing exactly 32 random bytes.");
}
if (!(faceThreshold > 0 && faceThreshold < 2)) {
    throw new Error("FACE_MATCH_THRESHOLD must be between 0 and 2.");
}

app.disable("x-powered-by");
app.use(helmet({
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'", "https://cdnjs.cloudflare.com", "https://fonts.googleapis.com"],
            fontSrc: ["'self'", "https://cdnjs.cloudflare.com", "https://fonts.gstatic.com", "data:"],
            imgSrc: ["'self'", "data:"],
            connectSrc: ["'self'"],
            mediaSrc: ["'self'"],
            objectSrc: ["'none'"],
            frameAncestors: ["'none'"]
        }
    }
}));
app.use(express.json({ limit: "16mb" }));
app.use(session({
    name: "aarohan.sid",
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        maxAge: 8 * 60 * 60 * 1000
    }
}));

const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-7",
    legacyHeaders: false
});

function apiError(status, message) {
    const error = new Error(message);
    error.status = status;
    return error;
}

function requireUser(req, res, next) {
    if (!req.session.user) return res.status(401).json({ error: "Please sign in to continue." });
    next();
}

function requireAdmin(req, res, next) {
    if (req.session.user?.role !== "Admin") {
        return res.status(403).json({ error: "Administrator access is required for this action." });
    }
    next();
}

function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return false;
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function currentLocalDate() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function cleanText(value, field, max = 160) {
    const text = String(value ?? "").trim();
    if (!text || text.length > max) throw apiError(400, `${field} is required and must be at most ${max} characters.`);
    return text;
}

function actorId(req) {
    return req.session.user.id;
}

async function logActivity(connection, req, type, description) {
    await connection.execute(
        "INSERT INTO activity_logs (activity_type, description, performed_by) VALUES (?, ?, ?)",
        [type, description.slice(0, 500), actorId(req)]
    );
}

async function withTransaction(work) {
    const connection = await database.getConnection();
    try {
        await connection.beginTransaction();
        const result = await work(connection);
        await connection.commit();
        return result;
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

function encodeDescriptor(descriptor) {
    if (!Array.isArray(descriptor) || descriptor.length !== 128 ||
        descriptor.some(value => !Number.isFinite(value) || value < -2 || value > 2)) {
        throw apiError(400, "A valid 128-value face descriptor is required.");
    }
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey, iv);
    const ciphertext = Buffer.concat([
        cipher.update(Buffer.from(JSON.stringify(descriptor), "utf8")),
        cipher.final()
    ]);
    return {
        ciphertext: ciphertext.toString("base64"),
        iv: iv.toString("base64"),
        authTag: cipher.getAuthTag().toString("base64")
    };
}

function decodeDescriptor(enrollment) {
    const decipher = crypto.createDecipheriv(
        "aes-256-gcm",
        encryptionKey,
        Buffer.from(enrollment.descriptor_iv, "base64")
    );
    decipher.setAuthTag(Buffer.from(enrollment.descriptor_auth_tag, "base64"));
    const plaintext = Buffer.concat([
        decipher.update(Buffer.from(enrollment.descriptor_ciphertext, "base64")),
        decipher.final()
    ]).toString("utf8");
    const descriptor = JSON.parse(plaintext);
    if (!Array.isArray(descriptor) || descriptor.length !== 128 ||
        descriptor.some(value => !Number.isFinite(value))) {
        throw new Error("Stored face descriptor failed integrity validation.");
    }
    return descriptor;
}

app.post("/api/auth/login", loginLimiter, async (req, res, next) => {
    try {
        const username = cleanText(req.body.username, "Username", 160);
        const password = String(req.body.password || "");
        const role = String(req.body.role || "");
        if (!["Admin", "Trainer"].includes(role)) {
            return res.status(400).json({ error: "Select a valid role." });
        }
        const [users] = await database.execute(
            "SELECT id, username, password_hash, display_name, role FROM users WHERE username = ? AND active = TRUE",
            [username]
        );
        const user = users[0];
        if (!user || user.role !== role || !(await bcrypt.compare(password, user.password_hash))) {
            return res.status(401).json({
                error: "Incorrect username, password, or selected role."
            });
        }
        req.session.regenerate(error => {
            if (error) return next(error);
            req.session.user = {
                id: user.id,
                username: user.username,
                name: user.display_name,
                role: user.role
            };
            req.session.save(saveError => {
                if (saveError) return next(saveError);
                res.json({ user: req.session.user });
            });
        });
    } catch (error) {
        next(error);
    }
});

app.post("/api/auth/logout", (req, res, next) => {
    req.session.destroy(error => {
        if (error) return next(error);
        res.clearCookie("aarohan.sid", { httpOnly: true, sameSite: "lax" });
        res.json({ ok: true });
    });
});

app.get("/api/auth/me", requireUser, (req, res) => res.json({ user: req.session.user }));

app.get("/api/students", requireUser, async (req, res, next) => {
    try {
        const [rows] = await database.execute(
            `SELECT student_id AS studentId, roll_number AS rollNumber,
                    student_name AS studentName, class_name AS studentClass,
                    program, DATE_FORMAT(registration_date, '%Y-%m-%d') AS joiningDate,
                    status
             FROM students ORDER BY student_name, student_id`
        );
        res.json(rows);
    } catch (error) { next(error); }
});

app.post("/api/students", requireUser, async (req, res, next) => {
    try {
        const student = {
            studentId: cleanText(req.body.studentId, "Student ID", 64),
            rollNumber: String(req.body.rollNumber || "").trim() || null,
            studentName: cleanText(req.body.studentName, "Student name"),
            studentClass: cleanText(req.body.studentClass, "Class / batch", 120),
            program: cleanText(req.body.program, "Program", 120),
            joiningDate: req.body.joiningDate || new Date().toISOString().slice(0, 10),
            status: req.body.status === "Inactive" ? "Inactive" : "Active"
        };
        if (!validDate(student.joiningDate)) throw apiError(400, "Registration date must be a valid date.");
        await withTransaction(async connection => {
            await connection.execute(
                `INSERT INTO students
                    (student_id, roll_number, student_name, class_name, program, registration_date, status)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [student.studentId, student.rollNumber, student.studentName, student.studentClass,
                    student.program, student.joiningDate, student.status]
            );
            await upsertDemoUser(connection, {
                username: student.studentName,
                displayName: student.studentName,
                role: "Trainer",
                active: student.status === "Active"
            });
            await logActivity(connection, req, "Student Added", `${student.studentName} was registered.`);
        });
        res.status(201).json(student);
    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "Student ID or roll number is already registered." });
        next(error);
    }
});

app.put("/api/students/:studentId", requireUser, async (req, res, next) => {
    try {
        const studentId = cleanText(req.params.studentId, "Student ID", 64);
        const student = {
            studentId: cleanText(req.body.studentId, "Student ID", 64),
            rollNumber: String(req.body.rollNumber || "").trim() || null,
            studentName: cleanText(req.body.studentName, "Student name"),
            studentClass: cleanText(req.body.studentClass, "Class / batch", 120),
            program: cleanText(req.body.program, "Program", 120),
            joiningDate: req.body.joiningDate,
            status: req.body.status === "Inactive" ? "Inactive" : "Active"
        };
        if (!validDate(student.joiningDate)) throw apiError(400, "Registration date must be a valid date.");
        const result = await withTransaction(async connection => {
            const [existing] = await connection.execute(
                "SELECT id, student_name FROM students WHERE student_id = ?",
                [studentId]
            );
            if (!existing[0]) throw apiError(404, "Student was not found.");
            await connection.execute(
                `UPDATE students SET student_id = ?, roll_number = ?, student_name = ?,
                    class_name = ?, program = ?, registration_date = ?, status = ?
                 WHERE student_id = ?`,
                [student.studentId, student.rollNumber, student.studentName, student.studentClass,
                    student.program, student.joiningDate, student.status, studentId]
            );
            await upsertDemoUser(connection, {
                username: student.studentName,
                displayName: student.studentName,
                role: "Trainer",
                active: student.status === "Active"
            });
            if (existing[0].student_name !== student.studentName) {
                await syncTrainerActiveStatus(connection, existing[0].student_name);
            }
            await logActivity(connection, req, "Student Updated", `${student.studentName} was updated.`);
            return student;
        });
        res.json(result);
    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "Student ID or roll number is already registered." });
        next(error);
    }
});

app.delete("/api/students/:studentId", requireAdmin, async (req, res, next) => {
    try {
        await withTransaction(async connection => {
            const [students] = await connection.execute(
                "SELECT id, student_name FROM students WHERE student_id = ?",
                [req.params.studentId]
            );
            if (!students[0]) throw apiError(404, "Student was not found.");
            await connection.execute(
                "UPDATE students SET status = 'Inactive' WHERE id = ?",
                [students[0].id]
            );
            await syncTrainerActiveStatus(connection, students[0].student_name);
            await logActivity(connection, req, "Student Deleted",
                `${students[0].student_name} was deactivated; attendance history was retained.`);
        });
        res.json({ ok: true });
    } catch (error) { next(error); }
});

app.get("/api/face-enrollments", requireAdmin, async (req, res, next) => {
    try {
        const [rows] = await database.execute(
            `SELECT s.student_id AS studentId, s.student_name AS studentName,
                    f.enrolled_at AS enrolledAt
             FROM face_enrollments f JOIN students s ON s.id = f.student_id
             ORDER BY s.student_name`
        );
        res.json(rows);
    } catch (error) { next(error); }
});

app.post("/api/face-enrollments", requireAdmin, async (req, res, next) => {
    try {
        const studentId = cleanText(req.body.studentId, "Student ID", 64);
        const consentedByName = cleanText(req.body.consentedByName, "Consent name");
        if (req.body.consentRecorded !== true) throw apiError(400, "Student or guardian consent must be recorded before enrollment.");
        const encrypted = encodeDescriptor(req.body.descriptor);
        const [students] = await database.execute(
            "SELECT id, student_name FROM students WHERE student_id = ? AND status = 'Active'",
            [studentId]
        );
        if (!students[0]) throw apiError(404, "An active student with that ID was not found.");
        try {
            await withTransaction(async connection => {
                await connection.execute(
                    `INSERT INTO face_enrollments
                        (student_id, descriptor_ciphertext, descriptor_iv, descriptor_auth_tag,
                         consent_recorded, consented_by_name, enrolled_by)
                     VALUES (?, ?, ?, ?, TRUE, ?, ?)`,
                    [students[0].id, encrypted.ciphertext, encrypted.iv, encrypted.authTag,
                        consentedByName, actorId(req)]
                );
                await logActivity(connection, req, "Face Enrolled", `Face enrollment recorded for ${students[0].student_name}; consent was recorded.`);
            });
        } catch (error) {
            if (error.code === "ER_DUP_ENTRY") throw apiError(409, "This student already has a face enrollment. Remove it before enrolling again.");
            throw error;
        }
        res.status(201).json({ ok: true, studentId, enrolledAt: new Date().toISOString() });
    } catch (error) { next(error); }
});

app.delete("/api/face-enrollments/:studentId", requireAdmin, async (req, res, next) => {
    try {
        const [rows] = await database.execute(
            `SELECT f.id, s.id AS numericId, s.student_name AS studentName
             FROM face_enrollments f JOIN students s ON s.id = f.student_id
             WHERE s.student_id = ?`,
            [req.params.studentId]
        );
        if (!rows[0]) throw apiError(404, "Face enrollment was not found.");
        await withTransaction(async connection => {
            await connection.execute("DELETE FROM face_enrollments WHERE id = ?", [rows[0].id]);
            await logActivity(connection, req, "Face Enrollment Removed", `Face enrollment removed for ${rows[0].studentName}.`);
        });
        res.json({ ok: true });
    } catch (error) { next(error); }
});

app.post("/api/face/recognize", requireUser, async (req, res, next) => {
    try {
        const descriptor = req.body.descriptor;
        const attendanceDate = req.body.date || currentLocalDate();
        if (!validDate(attendanceDate)) throw apiError(400, "Attendance date must be valid.");
        if (attendanceDate !== currentLocalDate()) throw apiError(400, "Face recognition can only mark attendance for today.");
        if (!Array.isArray(descriptor) || descriptor.length !== 128 ||
            descriptor.some(value => !Number.isFinite(value) || value < -2 || value > 2)) {
            throw apiError(400, "A valid 128-value face descriptor is required.");
        }
        const [enrollments] = await database.execute(
            `SELECT f.descriptor_ciphertext, f.descriptor_iv, f.descriptor_auth_tag,
                    s.id AS numericId, s.student_id AS studentId,
                    s.roll_number AS rollNumber, s.student_name AS studentName,
                    s.class_name AS studentClass
             FROM face_enrollments f JOIN students s ON s.id = f.student_id
             WHERE s.status = 'Active'`
        );
        const gallery = enrollments.map(enrollment => ({
            descriptor: decodeDescriptor(enrollment),
            enrollment
        }));
        const match = matchDescriptor(descriptor, gallery, faceThreshold);
        if (!match.matched) return res.json(match);
        const enrollment = match.item.enrollment;

        const result = await withTransaction(async connection => {
            const [insert] = await connection.execute(
                `INSERT IGNORE INTO attendance
                    (student_id, attendance_date, status, marked_at, source, marked_by)
                 VALUES (?, ?, 'Present', CURRENT_TIMESTAMP(), 'face', ?)`,
                [enrollment.numericId, attendanceDate, actorId(req)]
            );
            const [records] = await connection.execute(
                `SELECT DATE_FORMAT(attendance_date, '%Y-%m-%d') AS attendanceDate,
                        status, source, marked_at AS markedAt
                 FROM attendance WHERE student_id = ? AND attendance_date = ?`,
                [enrollment.numericId, attendanceDate]
            );
            if (insert.affectedRows) {
                await logActivity(connection, req, "Attendance Marked", `Face recognition marked ${enrollment.studentName} Present on ${attendanceDate}.`);
            }
            return { firstMark: insert.affectedRows === 1, record: records[0] };
        });
        res.json({
            matched: true,
            student: {
                studentId: enrollment.studentId,
                rollNumber: enrollment.rollNumber,
                studentName: enrollment.studentName,
                studentClass: enrollment.studentClass
            },
            attendance: result
        });
    } catch (error) { next(error); }
});

app.get("/api/attendance", requireUser, async (req, res, next) => {
    try {
        const date = req.query.date;
        const params = [];
        let dateClause = "";
        if (date) {
            if (!validDate(date)) throw apiError(400, "Attendance date must be valid.");
            dateClause = " AND a.attendance_date = ?";
            params.push(date);
        }
        const [rows] = await database.execute(
            `SELECT s.student_id AS studentId, s.roll_number AS rollNumber,
                    s.student_name AS studentName, s.class_name AS studentClass,
                    DATE_FORMAT(a.attendance_date, '%Y-%m-%d') AS date,
                    a.status, a.source, a.marked_at AS updatedAt
             FROM attendance a JOIN students s ON s.id = a.student_id
             WHERE 1 = 1${dateClause}
             ORDER BY a.attendance_date DESC, a.marked_at DESC`,
            params
        );
        res.json(rows);
    } catch (error) { next(error); }
});

app.post("/api/attendance/bulk", requireUser, async (req, res, next) => {
    try {
        const date = req.body.date;
        const entries = req.body.records;
        if (!validDate(date)) throw apiError(400, "Attendance date must be valid.");
        if (!Array.isArray(entries) || entries.length > 2000) throw apiError(400, "Attendance records must be an array of at most 2,000 entries.");
        if (entries.some(entry => !entry.studentId || !["Present", "Absent", "Late"].includes(entry.status))) {
            throw apiError(400, "Every attendance record must include a student ID and valid status.");
        }
        await withTransaction(async connection => {
            for (const entry of entries) {
                const [students] = await connection.execute(
                    "SELECT id, student_name FROM students WHERE student_id = ? AND status = 'Active'",
                    [String(entry.studentId)]
                );
                if (!students[0]) continue;
                const [old] = await connection.execute(
                    "SELECT status FROM attendance WHERE student_id = ? AND attendance_date = ?",
                    [students[0].id, date]
                );
                await connection.execute(
                    `INSERT INTO attendance
                        (student_id, attendance_date, status, marked_at, source, marked_by)
                     VALUES (?, ?, ?, CURRENT_TIMESTAMP(), 'manual', ?)
                      ON DUPLICATE KEY UPDATE status = VALUES(status), marked_at = CURRENT_TIMESTAMP(),
                        source = 'manual', marked_by = VALUES(marked_by)`,
                    [students[0].id, date, entry.status, actorId(req)]
                );
                if (old[0] && old[0].status !== entry.status) {
                    await logActivity(connection, req, "Attendance Corrected",
                        `${students[0].student_name}: ${old[0].status} changed to ${entry.status} for ${date}.`);
                }
            }
            await logActivity(connection, req, "Attendance Saved", `Manual attendance saved for ${date}.`);
        });
        res.json({ ok: true, saved: entries.length });
    } catch (error) { next(error); }
});

app.post("/api/attendance/manual", requireUser, async (req, res, next) => {
    try {
        const studentId = cleanText(req.body.studentId, "Student ID", 64);
        const date = req.body.date || currentLocalDate();
        if (!validDate(date)) throw apiError(400, "Attendance date must be valid.");
        if (date !== currentLocalDate()) throw apiError(400, "Manual face verification can only mark attendance for today.");
        const outcome = await withTransaction(async connection => {
            const [students] = await connection.execute(
                "SELECT id, student_name FROM students WHERE student_id = ? AND status = 'Active'",
                [studentId]
            );
            if (!students[0]) throw apiError(404, "Active student was not found.");
            const [old] = await connection.execute(
                "SELECT status FROM attendance WHERE student_id = ? AND attendance_date = ?",
                [students[0].id, date]
            );
            await connection.execute(
                `INSERT INTO attendance
                    (student_id, attendance_date, status, marked_at, source, marked_by)
                 VALUES (?, ?, 'Present', CURRENT_TIMESTAMP(), 'manual', ?)
                 ON DUPLICATE KEY UPDATE status = 'Present', marked_at = CURRENT_TIMESTAMP(),
                    source = 'manual', marked_by = VALUES(marked_by)`,
                [students[0].id, date, actorId(req)]
            );
            if (old[0] && old[0].status !== "Present") {
                await logActivity(connection, req, "Attendance Corrected",
                    `${students[0].student_name}: ${old[0].status} changed to Present for ${date} by manual verification.`);
            } else if (!old[0]) {
                await logActivity(connection, req, "Attendance Marked",
                    `${students[0].student_name} marked Present manually for ${date}.`);
            }
            return { studentName: students[0].student_name, alreadyPresent: old[0]?.status === "Present" };
        });
        res.json({ ok: true, ...outcome });
    } catch (error) { next(error); }
});

app.get("/api/dashboard", requireUser, async (req, res, next) => {
    try {
        const date = req.query.date || currentLocalDate();
        if (!validDate(date)) throw apiError(400, "Dashboard date must be valid.");
        const [[studentStats]] = await database.execute(
            "SELECT COUNT(*) AS totalStudents FROM students WHERE status = 'Active'"
        );
        const [[todayStats]] = await database.execute(
            `SELECT COUNT(*) AS marked, SUM(status IN ('Present', 'Late')) AS present,
                    SUM(status = 'Late') AS lateArrivals,
                    SUM(source = 'face') AS faceAttendance,
                    SUM(source = 'manual') AS manualAttendance
             FROM attendance WHERE attendance_date = ?`,
            [date]
        );
        const [recentAttendance] = await database.execute(
            `SELECT s.student_id AS studentId, s.student_name AS studentName,
                    DATE_FORMAT(a.attendance_date, '%Y-%m-%d') AS date,
                    DATE_FORMAT(a.marked_at, '%H:%i') AS time, a.status, a.source
             FROM attendance a JOIN students s ON s.id = a.student_id
             ORDER BY a.marked_at DESC LIMIT 10`
        );
        const [recentActivities] = await database.execute(
            `SELECT l.activity_type AS type, l.description,
                    COALESCE(u.display_name, 'System') AS name, l.occurred_at AS timestamp
             FROM activity_logs l LEFT JOIN users u ON u.id = l.performed_by
             ORDER BY l.occurred_at DESC LIMIT 5`
        );
        const totalStudents = Number(studentStats.totalStudents);
        const present = Number(todayStats.present || 0);
        res.json({
            totalStudents,
            present,
            absent: Math.max(0, totalStudents - present),
            lateArrivals: Number(todayStats.lateArrivals || 0),
            faceAttendance: Number(todayStats.faceAttendance || 0),
            manualAttendance: Number(todayStats.manualAttendance || 0),
            attendanceRate: totalStudents ? Math.round((present / totalStudents) * 100) : 0,
            recentAttendance,
            recentActivities
        });
    } catch (error) { next(error); }
});

app.get("/api/activities", requireUser, async (req, res, next) => {
    try {
        const [rows] = await database.execute(
            `SELECT l.activity_type AS type, l.description,
                    COALESCE(u.username, 'System') AS username,
                    COALESCE(u.display_name, 'System') AS name,
                    COALESCE(u.role, 'System') AS role, l.occurred_at AS timestamp
             FROM activity_logs l LEFT JOIN users u ON u.id = l.performed_by
             ORDER BY l.occurred_at DESC LIMIT 2000`
        );
        res.json(rows);
    } catch (error) { next(error); }
});

app.get("/api/reports", requireUser, async (req, res, next) => {
    try {
        const from = req.query.from || "";
        const to = req.query.to || "";
        if (from && !validDate(from) || to && !validDate(to) || from && to && from > to) {
            throw apiError(400, "Report date range is invalid.");
        }
        const conditions = [];
        const params = [];
        if (from) { conditions.push("a.attendance_date >= ?"); params.push(from); }
        if (to) { conditions.push("a.attendance_date <= ?"); params.push(to); }
        const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
        const [records] = await database.execute(
            `SELECT s.student_id AS studentId, s.student_name AS studentName,
                    DATE_FORMAT(a.attendance_date, '%Y-%m-%d') AS date,
                    a.status, a.source, a.marked_at AS markedAt
             FROM attendance a JOIN students s ON s.id = a.student_id ${where}
             ORDER BY a.attendance_date DESC, s.student_name`,
            params
        );
        const [students] = await database.execute(
            "SELECT student_id AS studentId, student_name AS studentName FROM students ORDER BY student_name"
        );
        res.json({ records, students });
    } catch (error) { next(error); }
});

app.post("/api/migrate/local-storage", requireAdmin, async (req, res, next) => {
    try {
        const students = Array.isArray(req.body.students) ? req.body.students.slice(0, 10000) : [];
        const attendance = Array.isArray(req.body.attendance) ? req.body.attendance.slice(0, 50000) : [];
        const activities = Array.isArray(req.body.activities) ? req.body.activities.slice(0, 50000) : [];
        const imported = await withTransaction(async connection => {
            let studentCount = 0;
            let attendanceCount = 0;
            let activityCount = 0;
            for (const item of students) {
                if (!item || !item.studentId || !item.studentName || !item.studentClass || !item.program) continue;
                const joiningDate = validDate(item.joiningDate) ? item.joiningDate : new Date().toISOString().slice(0, 10);
                const [result] = await connection.execute(
                    `INSERT IGNORE INTO students
                        (student_id, roll_number, student_name, class_name, program, registration_date, status)
                     VALUES (?, ?, ?, ?, ?, ?, ?)`,
                    [String(item.studentId).slice(0, 64), String(item.rollNumber || "").slice(0, 64) || null,
                        String(item.studentName).slice(0, 160), String(item.studentClass).slice(0, 120),
                        String(item.program).slice(0, 120), joiningDate,
                        item.status === "Inactive" ? "Inactive" : "Active"]
                );
                studentCount += result.affectedRows;
            }
            const trainerCount = await syncDemoTrainerUsers(connection);
            for (const item of attendance) {
                if (!item || !item.studentId || !validDate(item.date) ||
                    !["Present", "Absent", "Late"].includes(item.status)) continue;
                const markedAt = item.updatedAt && !Number.isNaN(Date.parse(item.updatedAt))
                    ? new Date(item.updatedAt).toISOString().slice(0, 19).replace("T", " ")
                    : `${item.date} 00:00:00`;
                const [result] = await connection.execute(
                    `INSERT IGNORE INTO attendance
                        (student_id, attendance_date, status, marked_at, source)
                     SELECT id, ?, ?, ?, 'manual'
                     FROM students WHERE student_id = ?`,
                    [item.date, item.status, markedAt, String(item.studentId)]
                );
                attendanceCount += result.affectedRows;
            }
            for (const item of activities) {
                if (!item || !item.type || !item.description) continue;
                const payload = JSON.stringify([item.type, item.description, item.timestamp || ""]);
                const legacyKey = crypto.createHash("sha256").update(payload).digest("hex");
                const timestamp = item.timestamp && !Number.isNaN(Date.parse(item.timestamp))
                    ? new Date(item.timestamp) : new Date();
                const [result] = await connection.execute(
                    `INSERT IGNORE INTO activity_logs
                        (activity_type, description, occurred_at, legacy_key)
                     VALUES (?, ?, ?, ?)`,
                    [String(item.type).slice(0, 80), String(item.description).slice(0, 500), timestamp, legacyKey]
                );
                activityCount += result.affectedRows;
            }
            return {
                students: studentCount,
                attendance: attendanceCount,
                activities: activityCount,
                trainers: trainerCount
            };
        });
        res.json({ ok: true, imported });
    } catch (error) { next(error); }
});

app.use("/api", (req, res) => res.status(404).json({ error: "API endpoint not found." }));

const projectRoot = __dirname;
app.use((req, res, next) => {
    if (/^\/(?:server\.js|package(?:-lock)?\.json|\.env|db(?:\/|$)|scripts(?:\/|$)|tests(?:\/|$)|node_modules(?:\/|$))/i.test(req.path)) {
        return res.sendStatus(404);
    }
    next();
});
app.use(express.static(projectRoot, { dotfiles: "deny", extensions: ["html"] }));

app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.code === "ER_ACCESS_DENIED_ERROR") {
        console.error("MySQL rejected the configured database account.");
        return res.status(503).json({
            error: "MySQL rejected DB_USER/DB_PASSWORD. Check the app account password and its database privileges."
        });
    }
    if (["ER_NO_SUCH_TABLE", "ER_BAD_DB_ERROR", "ECONNREFUSED"].includes(error.code)) {
        console.error("Database error:", error.message);
        return res.status(503).json({
            error: "Database unavailable or schema not installed. Check MySQL, DB_NAME, and db/schema.sql."
        });
    }
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "A record with the same unique value already exists." });
    console.error(error);
    res.status(error.status || 500).json({ error: error.status ? error.message : "The request could not be completed." });
});

if (require.main === module) {
    app.listen(port, () => {
        console.log(`Aarohan is running at http://localhost:${port}`);
    });
}

module.exports = app;
