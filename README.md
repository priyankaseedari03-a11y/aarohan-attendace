# Aarohan Smart Attendance

The original HTML/CSS/JavaScript pages remain in the project. This upgrade adds a Node.js/Express API and MySQL persistence, encrypted face descriptors, and local webcam recognition. Existing browser `localStorage` records are copied into MySQL the first time an administrator visits the dashboard; the browser copy is not deleted. The import is repeat-safe.

## Files and integration

- `server.js`, `api.js`, `app.js`: API, session-backed authentication, frontend API helper, and one-time legacy-record import.
- `db/schema.sql`: creates the new MySQL database and required user, student, face-enrollment, attendance, and activity-log tables. It does not drop existing databases or tables.
- `scripts/create-user.js`: creates a password-hashed Admin or Trainer account.
- `scripts/copy-face-models.js`: copies the recognition library and required model files into local static asset folders after dependency installation.
- `face-registration.html`, `face-registration.css`, `face-registration.js`: consent-gated administrator enrollment.
- `face-attendance.html`, `face-attendance.css`, `face-attendance.js`: live recognition and attendance.
- Existing page scripts are updated to use the API; existing page designs and links remain.

## Setup on Windows

1. Install Node.js 20+ and MySQL 8+, then start the MySQL service.
2. From the project folder run:

   ```powershell
   Copy-Item .env.example .env
   ```

3. Generate a 32-byte encryption key and set the environment values in `.env`:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

   Use the generated value for `BIOMETRIC_ENCRYPTION_KEY`; set a unique long random `SESSION_SECRET` and a MySQL account/password. Keep `.env` private and backed up securely. Losing the encryption key makes face enrollment descriptors unusable.
4. In MySQL Workbench or the MySQL command line, run `db/schema.sql` as a database administrator. The SQL creates a new database and uses `CREATE TABLE IF NOT EXISTS`; it does not delete prior records. It also safely widens the users table name fields to support student names as Trainer usernames.
5. Create a least-privilege app account in MySQL, replacing the example password with your own:

   ```sql
   CREATE USER 'aarohan_app'@'127.0.0.1' IDENTIFIED BY 'use-a-unique-long-password';
   GRANT SELECT, INSERT, UPDATE, DELETE ON aarohan_attendance.* TO 'aarohan_app'@'127.0.0.1';
   FLUSH PRIVILEGES;
   ```

   Set the matching credentials in `.env`.
6. Install dependencies and prepare local recognition assets:

   ```powershell
   npm install
   ```

7. Set up the requested demo accounts:

   ```powershell
   npm run setup-demo-users
   ```

   Enter the Admin's registered name when prompted; existing students are synchronized as Trainer usernames. New student registrations also create or update a matching Trainer account. The demo passwords are `admin@123` for Admin and `trainer@123` for Trainer; passwords are stored as bcrypt hashes and never sent to frontend JavaScript. These shared demo passwords are for local testing only. Replace this setup with unique credentials before any real deployment.
8. Start the application and open `http://localhost:3000`:

   ```powershell
   npm start
   ```

   Camera access requires localhost or HTTPS. Keep the application server's local timezone set to the school's timezone because face recognition only records attendance for the server's current local date. Do not deploy the in-memory session store on a multi-process/production server; configure a persistent session store and HTTPS before deployment.
9. Run the focused matching tests:

   ```powershell
   npm test
   ```

## Face enrollment and attendance

An Admin signs in, opens Face Registration, selects an active student, records student/guardian consent, and captures a clear webcam frame. Enrollment stores only one encrypted 128-value face descriptor, its AES-256-GCM IV/authentication tag, consent name, and enrollment metadata; raw frames are never uploaded or retained. The descriptor is protected by `BIOMETRIC_ENCRYPTION_KEY`.

Face Attendance loads local face detector, landmark, and recognition models, computes a descriptor in the browser, and sends that vector over the same-origin authenticated API. The server decrypts enrolled vectors, compares Euclidean descriptor distances, rejects uncertain/ambiguous matches, and inserts one Present record per student/date. Existing same-day attendance is not overwritten by recognition. Manual attendance remains available from Attendance. Recognition is not liveness detection; keep an attendant present, verify uncertain identities manually, and do not treat this as an access-control mechanism.

## Operational/privacy notes

- If the student dropdown stays on “Loading” or the camera reports “Failed to fetch”, the page is likely running through VS Code Live Server or `file://`. Start the Express app with `npm start`, sign in, and open the page at `http://localhost:3000/face-attendance.html`. The API, local model weights, login session, and MySQL database must all be available from that app.
- If models load but camera access fails, allow camera permission for `localhost`, connect a webcam, and retry. Browser camera access requires `localhost` or HTTPS.
- Face enrollment is Admin-only; users may view attendance and use the attendance page. Student deletion is a soft deactivation so linked attendance history remains intact.
- Demo Trainer usernames match registered student names. Deactivating a student disables that Trainer account; reactivating the student enables it again.
- Obtain and retain appropriate student/guardian consent under applicable law and institutional policy. Restrict the server, database, backups, and encryption key to authorized staff. A production deployment should add a persistent session store, HTTPS, key rotation/retention procedures, and a documented consent withdrawal/deletion process.
- The default face threshold is configurable using `FACE_MATCH_THRESHOLD` in `.env`; do not lower it to force matches. Calibrate with the actual camera and enrollment conditions and prefer Unknown/manual verification over a false match.
- Legacy data only migrates from the same browser profile and origin where it was previously stored. No existing records are removed; the import ignores rows already present in the new database.
