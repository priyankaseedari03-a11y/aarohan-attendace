document.addEventListener("DOMContentLoaded", function () {
    const dateInput = document.getElementById("attendanceDate");
    const tableBody = document.getElementById("attendanceTableBody");
    const savedBody = document.getElementById("savedAttendanceBody");
    const message = document.getElementById("attendanceMessage");
    let students = [];
    let records = [];

    function localDate() {
        const now = new Date();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    }

    function escapeHTML(value) {
        return String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
        })[char]);
    }

    function updateSummary() {
        const selects = [...document.querySelectorAll(".status-select")];
        document.getElementById("totalCount").textContent = selects.length;
        document.getElementById("presentCount").textContent = selects.filter(item => item.value === "Present").length;
        document.getElementById("absentCount").textContent = selects.filter(item => item.value === "Absent").length;
        document.getElementById("lateCount").textContent = selects.filter(item => item.value === "Late").length;
    }

    async function loadPage() {
        const [studentResult, attendanceResult] = await Promise.all([
            AarohanAPI.get("/api/students"),
            AarohanAPI.get(`/api/attendance?date=${encodeURIComponent(dateInput.value)}`)
        ]);
        students = studentResult.filter(student => student.status === "Active");
        records = await AarohanAPI.get("/api/attendance");
        const savedById = new Map(attendanceResult.map(record => [record.studentId, record]));
        if (!students.length) {
            tableBody.innerHTML = `<tr><td colspan="4">${studentResult.length ? "No active students are available for attendance." : 'No students found. Please <a href="add%20student.html">register students first</a>.'}</td></tr>`;
        } else {
            tableBody.innerHTML = students.map(student => {
                const saved = savedById.get(student.studentId);
                const status = saved ? saved.status : "Present";
                return `<tr><td>${escapeHTML(student.studentId)}</td><td>${escapeHTML(student.studentName)}</td>
                    <td>${escapeHTML(student.studentClass)}</td><td><select class="status-select" data-student-id="${escapeHTML(student.studentId)}">
                    <option ${status === "Present" ? "selected" : ""}>Present</option>
                    <option ${status === "Absent" ? "selected" : ""}>Absent</option>
                    <option ${status === "Late" ? "selected" : ""}>Late</option></select></td></tr>`;
            }).join("");
        }
        tableBody.querySelectorAll(".status-select").forEach(select => select.addEventListener("change", updateSummary));
        updateSummary();
        renderSavedRecords();
    }

    function renderSavedRecords() {
        if (!records.length) {
            savedBody.innerHTML = '<tr><td colspan="4">No attendance records saved yet.</td></tr>';
            return;
        }
        savedBody.innerHTML = records.slice(0, 100).map(record => `
            <tr><td>${escapeHTML(record.date)}</td><td>${escapeHTML(record.studentId)}</td>
            <td>${escapeHTML(record.studentName)}</td><td>${escapeHTML(record.status)}${record.source === "face" ? " · Face" : " · Manual"}</td></tr>
        `).join("");
    }

    document.getElementById("markAllPresent").addEventListener("click", function () {
        tableBody.querySelectorAll(".status-select").forEach(select => { select.value = "Present"; });
        updateSummary();
        message.textContent = "All students marked Present. Click Save Attendance to confirm.";
        message.style.color = "#2166a5";
    });

    document.getElementById("saveAttendance").addEventListener("click", async function () {
        if (!dateInput.value) {
            message.textContent = "Please select an attendance date.";
            message.style.color = "#c0392b";
            return;
        }
        const entries = [...tableBody.querySelectorAll(".status-select")].map(select => ({
            studentId: select.dataset.studentId,
            status: select.value
        }));
        if (!entries.length) {
            message.textContent = "Register active students before saving attendance.";
            message.style.color = "#c0392b";
            return;
        }
        const button = this;
        button.disabled = true;
        try {
            await AarohanAPI.post("/api/attendance/bulk", { date: dateInput.value, records: entries });
            AarohanAPI.notifyUpdated();
            message.textContent = "Attendance saved successfully.";
            message.style.color = "#2166a5";
            await loadPage();
        } catch (error) {
            message.textContent = error.message || "Unable to save attendance.";
            message.style.color = "#c0392b";
        } finally {
            button.disabled = false;
        }
    });

    dateInput.value = localDate();
    dateInput.addEventListener("change", () => {
        message.textContent = "";
        loadPage().catch(error => {
            message.textContent = error.message;
            message.style.color = "#c0392b";
        });
    });
    window.addEventListener("aarohan:data-updated", () => loadPage().catch(console.error));
    window.addEventListener("storage", event => {
        if (event.key === "aarohanDataUpdated") loadPage().catch(console.error);
    });
    loadPage().catch(error => {
        message.textContent = error.message || "Could not load attendance.";
        message.style.color = "#c0392b";
    });
});
