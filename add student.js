document.addEventListener("DOMContentLoaded", function () {
    const form = document.getElementById("studentForm");
    const message = document.getElementById("formMessage");
    const table = document.getElementById("studentTable");
    let students = [];
    let editingStudentId = null;

    function escapeHTML(value) {
        return String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
        })[char]);
    }

    function showMessage(text, isError) {
        message.textContent = text;
        message.style.color = isError ? "#c0392b" : "#2166a5";
    }

    async function loadStudents() {
        students = await AarohanAPI.get("/api/students");
        renderStudents();
    }

    function renderStudents() {
        if (!students.length) {
            table.innerHTML = '<tr><td colspan="8">No students registered yet.</td></tr>';
            return;
        }
        table.innerHTML = students.slice().reverse().map(student => {
            const editing = student.studentId === editingStudentId;
            const cell = (field, value, type) => editing
                ? `<input class="inline-edit-field" data-field="${field}" type="${type}" value="${escapeHTML(value || "")}" required>`
                : escapeHTML(value || "-");
            return `<tr>
                <td>${cell("studentId", student.studentId, "text")}</td>
                <td>${cell("rollNumber", student.rollNumber || "", "text")}</td>
                <td>${cell("studentName", student.studentName, "text")}</td>
                <td>${cell("studentClass", student.studentClass, "text")}</td>
                <td>${cell("program", student.program, "text")}</td>
                <td>${cell("joiningDate", student.joiningDate, "date")}</td>
                <td>${editing
                    ? `<select class="inline-edit-field" data-field="status"><option ${student.status === "Active" ? "selected" : ""}>Active</option><option ${student.status === "Inactive" ? "selected" : ""}>Inactive</option></select>`
                    : escapeHTML(student.status)}</td>
                <td><div class="row-actions">${editing
                    ? `<button type="button" data-action="save" data-id="${escapeHTML(student.studentId)}">Save</button><button type="button" class="reset-btn" data-action="cancel">Cancel</button>`
                    : `<button type="button" class="edit-btn" data-action="edit" data-id="${escapeHTML(student.studentId)}">Edit</button><button type="button" class="delete-btn" data-action="delete" data-id="${escapeHTML(student.studentId)}">Deactivate</button>`}
                </div></td>
            </tr>`;
        }).join("");
    }

    form.addEventListener("submit", async event => {
        event.preventDefault();
        const student = {
            studentId: document.getElementById("studentId").value.trim(),
            rollNumber: document.getElementById("rollNumber").value.trim(),
            studentName: document.getElementById("studentName").value.trim(),
            studentClass: document.getElementById("studentClass").value.trim(),
            program: document.getElementById("program").value.trim(),
            joiningDate: document.getElementById("joiningDate").value,
            status: document.getElementById("studentStatus").value
        };
        const submit = document.getElementById("submitButton");
        submit.disabled = true;
        try {
            await AarohanAPI.post("/api/students", student);
            AarohanAPI.notifyUpdated();
            form.reset();
            showMessage("Student registered successfully.", false);
            await loadStudents();
        } catch (error) {
            showMessage(error.message || "Student could not be registered.", true);
        } finally {
            submit.disabled = false;
        }
    });

    table.addEventListener("click", async event => {
        const button = event.target.closest("button[data-action]");
        if (!button) return;
        const action = button.dataset.action;
        if (action === "cancel") {
            editingStudentId = null;
            renderStudents();
            return;
        }
        const current = students.find(item => item.studentId === button.dataset.id);
        if (!current) return showMessage("Student was not found. Refresh and retry.", true);
        if (action === "edit") {
            editingStudentId = current.studentId;
            renderStudents();
            table.querySelector('[data-field="studentName"]').focus();
            return;
        }
        if (action === "delete") {
            if (!window.confirm(`Deactivate ${current.studentName}? Attendance history will remain.`)) return;
            try {
                await AarohanAPI.delete(`/api/students/${encodeURIComponent(current.studentId)}`);
                AarohanAPI.notifyUpdated();
                showMessage("Student deactivated. Historical records were retained.", false);
                await loadStudents();
            } catch (error) {
                showMessage(error.message, true);
            }
            return;
        }
        if (action === "save") {
            const row = button.closest("tr");
            const update = {
                studentId: row.querySelector('[data-field="studentId"]').value.trim(),
                rollNumber: row.querySelector('[data-field="rollNumber"]').value.trim(),
                studentName: row.querySelector('[data-field="studentName"]').value.trim(),
                studentClass: row.querySelector('[data-field="studentClass"]').value.trim(),
                program: row.querySelector('[data-field="program"]').value.trim(),
                joiningDate: row.querySelector('[data-field="joiningDate"]').value,
                status: row.querySelector('[data-field="status"]').value
            };
            try {
                await AarohanAPI.put(`/api/students/${encodeURIComponent(current.studentId)}`, update);
                AarohanAPI.notifyUpdated();
                editingStudentId = null;
                showMessage("Student updated successfully.", false);
                await loadStudents();
            } catch (error) {
                showMessage(error.message || "Student could not be updated.", true);
            }
        }
    });

    form.addEventListener("reset", () => { message.textContent = ""; });
    window.addEventListener("aarohan:data-updated", loadStudents);
    window.addEventListener("storage", event => {
        if (event.key === "aarohanDataUpdated") loadStudents().catch(console.error);
    });
    loadStudents().catch(error => showMessage(error.message || "Could not load students.", true));
});
