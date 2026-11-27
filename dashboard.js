document.addEventListener("DOMContentLoaded", function () {
    const fields = {
        totalStudents: document.getElementById("totalStudents"),
        present: document.getElementById("presentStudents"),
        absent: document.getElementById("absentStudents"),
        rate: document.getElementById("attendanceRate"),
        late: document.getElementById("lateArrivals"),
        face: document.getElementById("faceAttendance"),
        manual: document.getElementById("manualAttendance"),
        studentCount: document.getElementById("dashboardStudentCount"),
        students: document.getElementById("dashboardStudentsTable"),
        attendance: document.getElementById("recentAttendanceTable"),
        activities: document.getElementById("recentActivities")
    };

    function escapeHTML(value) {
        return String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
        })[char]);
    }

    function localDate() {
        const now = new Date();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    }

    async function renderDashboard() {
        try {
            const [data, students] = await Promise.all([
                AarohanAPI.get(`/api/dashboard?date=${localDate()}`),
                AarohanAPI.get("/api/students")
            ]);
            fields.totalStudents.textContent = data.totalStudents;
            fields.present.textContent = data.present;
            fields.absent.textContent = data.absent;
            fields.rate.textContent = `${data.attendanceRate}%`;
            fields.late.textContent = data.lateArrivals;
            fields.face.textContent = data.faceAttendance;
            fields.manual.textContent = data.manualAttendance;
            fields.studentCount.textContent = `${students.length} student${students.length === 1 ? "" : "s"} registered`;
            fields.students.innerHTML = students.length
                ? students.map(student => `
                    <tr>
                        <td>${escapeHTML(student.studentId)}</td>
                        <td>${escapeHTML(student.rollNumber || "-")}</td>
                        <td>${escapeHTML(student.studentName)}</td>
                        <td>${escapeHTML(student.studentClass)}</td>
                        <td>${escapeHTML(student.program)}</td>
                        <td>${escapeHTML(student.joiningDate)}</td>
                        <td>${escapeHTML(student.status)}</td>
                    </tr>
                `).join("")
                : '<tr><td colspan="7">No students registered yet.</td></tr>';
            fields.attendance.innerHTML = data.recentAttendance.length
                ? data.recentAttendance.map(record => `
                    <tr><td>${escapeHTML(record.studentId)}</td>
                    <td>${escapeHTML(record.studentName)}</td>
                    <td>${escapeHTML(record.date)}</td><td>${escapeHTML(record.time || "-")}</td>
                    <td>${escapeHTML(record.status)}${record.source === "face" ? " · Face" : ""}</td></tr>
                `).join("")
                : '<tr><td colspan="5">No attendance records available.</td></tr>';
            fields.activities.innerHTML = data.recentActivities.length
                ? data.recentActivities.map(activity => `<p><strong>${escapeHTML(activity.type)}</strong>: ${escapeHTML(activity.description)}</p>`).join("")
                : "<p>No activities available yet.</p>";
        } catch (error) {
            console.error("Could not load dashboard statistics.", error);
            fields.studentCount.textContent = "Could not load student details";
            fields.students.innerHTML = `<tr><td colspan="7" role="alert">${escapeHTML(error.message)}</td></tr>`;
            fields.activities.innerHTML = `<p role="alert">${escapeHTML(error.message)}</p>`;
        }
    }

    window.addEventListener("aarohan:data-updated", renderDashboard);
    window.addEventListener("storage", event => {
        if (event.key === "aarohanDataUpdated") renderDashboard();
    });
    window.setInterval(renderDashboard, 30000);
    renderDashboard();
});
