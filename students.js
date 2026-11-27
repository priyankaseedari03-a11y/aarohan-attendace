document.addEventListener("DOMContentLoaded", function () {
    const body = document.getElementById("studentsTableBody");
    const search = document.getElementById("studentSearch");
    let students = [];

    function escapeHTML(value) {
        return String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
        })[char]);
    }

    async function loadStudents() {
        students = await AarohanAPI.get("/api/students");
        renderStudents();
    }

    function renderStudents() {
        const active = students.filter(student => student.status === "Active").length;
        const inactive = students.length - active;
        document.getElementById("totalStudents").textContent = students.length;
        document.getElementById("activeStudents").textContent = active;
        document.getElementById("inactiveStudents").textContent = inactive;
        const query = search.value.trim().toLowerCase();
        const visible = students.filter(student =>
            [student.studentId, student.rollNumber, student.studentName, student.studentClass, student.program, student.status]
                .some(value => String(value || "").toLowerCase().includes(query))
        );
        if (!visible.length) {
            body.innerHTML = `<tr><td colspan="7">${students.length ? "No matching students found." : "No students registered yet."}</td></tr>`;
            return;
        }
        body.innerHTML = visible.map(student => `
            <tr>
                <td>${escapeHTML(student.studentId)}</td>
                <td>${escapeHTML(student.rollNumber || "-")}</td>
                <td>${escapeHTML(student.studentName)}</td>
                <td>${escapeHTML(student.studentClass)}</td>
                <td>${escapeHTML(student.program)}</td>
                <td>${escapeHTML(student.joiningDate)}</td>
                <td><span class="${student.status === "Active" ? "status-active" : "status-inactive"}">${escapeHTML(student.status)}</span></td>
            </tr>`).join("");
    }

    search.addEventListener("input", renderStudents);
    window.addEventListener("aarohan:data-updated", () => loadStudents().catch(console.error));
    window.addEventListener("storage", event => {
        if (event.key === "aarohanDataUpdated") loadStudents().catch(console.error);
    });
    loadStudents().catch(error => {
        body.innerHTML = `<tr><td colspan="7">${escapeHTML(error.message)}</td></tr>`;
    });
});
