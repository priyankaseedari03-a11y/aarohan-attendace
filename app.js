document.addEventListener("DOMContentLoaded", async function () {
    function showBackendWarning(text) {
        let warning = document.getElementById("backendWarning");
        if (!warning) {
            warning = document.createElement("div");
            warning.id = "backendWarning";
            warning.setAttribute("role", "alert");
            warning.style.cssText = "position:fixed;z-index:10000;top:12px;left:50%;transform:translateX(-50%);max-width:90vw;padding:12px 18px;border-radius:8px;background:#fff0df;color:#7a3412;border:1px solid #fed7aa;font:600 14px/1.5 Arial,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.12)";
            document.body.prepend(warning);
        }
        warning.textContent = text;
    }

    const user = (() => {
        try {
            return JSON.parse(localStorage.getItem("aarohanCurrentUser") || "null");
        } catch (error) {
            console.error("Could not read the current user.", error);
            return null;
        }
    })();

    try {
        const session = await AarohanAPI.get("/api/auth/me");
        localStorage.setItem("aarohanCurrentUser", JSON.stringify(session.user));
        document.querySelectorAll("[data-current-user]").forEach(node => {
            node.textContent = session.user.name || session.user.username;
        });
        document.querySelectorAll("[data-current-role]").forEach(node => {
            node.textContent = session.user.role;
        });
        if (document.body.dataset.adminOnly === "true" && session.user.role !== "Admin") {
            window.alert("Administrator access is required to manage face enrollments.");
            window.location.replace("dashboard.html");
            return;
        }

        if (window.location.pathname.endsWith("dashboard.html") &&
            session.user.role === "Admin" &&
            localStorage.getItem("aarohanLegacyDataImported") !== "true") {
            await migrateLegacyData();
        }
    } catch (error) {
        if (error.status === 401) {
            localStorage.removeItem("aarohanCurrentUser");
            window.location.replace("login.html");
            return;
        }
        console.error("Unable to verify the current session.", error);
        if (!error.status || error.status === 404) {
            showBackendWarning("Aarohan's backend is not available at this address. Run `npm start` and open http://localhost:3000 (not file:// or VS Code Live Server).");
        } else if (error.status >= 500) {
            showBackendWarning(error.message);
        }
    }

    document.querySelectorAll("[data-logout]").forEach(button => {
        button.addEventListener("click", async event => {
            event.preventDefault();
            try {
                await AarohanAPI.post("/api/auth/logout", {});
                localStorage.removeItem("aarohanCurrentUser");
                window.location.replace("login.html");
            } catch (error) {
                console.error("Unable to end the session.", error);
                window.alert(error.message);
            }
        });
    });

    async function migrateLegacyData() {
        function parse(key) {
            try {
                const value = JSON.parse(localStorage.getItem(key) || "[]");
                return Array.isArray(value) ? value : [];
            } catch (error) {
                console.error(`Could not read previous ${key} records.`, error);
                return [];
            }
        }

        const data = {
            students: parse("aarohanStudents"),
            attendance: parse("aarohanAttendance"),
            activities: parse("aarohanActivities")
        };
        if (!data.students.length && !data.attendance.length && !data.activities.length) {
            localStorage.setItem("aarohanLegacyDataImported", "true");
            return;
        }
        try {
            const result = await AarohanAPI.post("/api/migrate/local-storage", data);
            localStorage.setItem("aarohanLegacyDataImported", "true");
            if (result.imported.students || result.imported.attendance || result.imported.activities) {
                AarohanAPI.notifyUpdated();
                console.info("Imported prior browser records into the Aarohan database.", result.imported);
            }
        } catch (error) {
            console.error("Previous browser records were not imported; they remain untouched.", error);
        }
    }
});
