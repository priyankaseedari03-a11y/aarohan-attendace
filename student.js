const studentForm = document.getElementById("studentForm");
const studentTable = document.getElementById("studentTable");
const studentCount = document.getElementById("studentCount");
const studentSearch = document.getElementById("studentSearch");
const formMessage = document.getElementById("formMessage");
const studentStorageKey = "aarohanStudents";

function showMessage(message, type) {
    formMessage.textContent = message;
    formMessage.className = `form-message ${type}`;
}

function getStudents() {
    const savedStudents = localStorage.getItem(studentStorageKey);
    if (!savedStudents) {
        return [];
    }

    const students = JSON.parse(savedStudents);
    if (!Array.isArray(students)) {
        throw new Error("Saved student data is not in the expected format.");
    }
    return students;
}

function renderStudents() {
    const students = getStudents();
    const query = studentSearch.value.trim().toLowerCase();
    const filteredStudents = students.filter((student) =>
        student.id.toLowerCase().includes(query) ||
        student.name.toLowerCase().includes(query)
    );

    studentCount.textContent = students.length;
    studentTable.replaceChildren();

    if (filteredStudents.length === 0) {
        const row = studentTable.insertRow();
        const cell = row.insertCell();
        cell.colSpan = 6;
        cell.textContent = students.length === 0
            ? "No students registered yet."
            : "No matching students found.";
        return;
    }

    filteredStudents.forEach((student) => {
        const row = studentTable.insertRow();
        [
            student.id,
            student.name,
            student.className,
            student.program,
            student.registrationDate,
        ].forEach((value) => {
            row.insertCell().textContent = value;
        });

        const statusCell = row.insertCell();
        const status = document.createElement("span");
        status.className = student.status === "Active" ? "status-active" : "status-inactive";
        status.textContent = student.status;
        statusCell.appendChild(status);
    });
}

studentForm.addEventListener("submit", (event) => {
    event.preventDefault();

    try {
        const students = getStudents();
        const student = {
            id: document.getElementById("studentId").value.trim(),
            name: document.getElementById("studentName").value.trim(),
            className: document.getElementById("studentClass").value,
            program: document.getElementById("program").value,
            registrationDate: document.getElementById("joiningDate").value,
            status: document.getElementById("studentStatus").value,
        };

        if (students.some((savedStudent) =>
            savedStudent.id.toLowerCase() === student.id.toLowerCase()
        )) {
            showMessage("A student with this ID is already registered.", "error");
            return;
        }

        students.unshift(student);
        localStorage.setItem(studentStorageKey, JSON.stringify(students));
        studentForm.reset();
        showMessage("Student registered successfully.", "success");
        renderStudents();
    } catch (error) {
        console.error("Unable to save student registration.", error);
        showMessage("Could not save student registration. Please check browser storage and try again.", "error");
    }
});

studentSearch.addEventListener("input", () => {
    try {
        renderStudents();
    } catch (error) {
        console.error("Unable to load registered students.", error);
        showMessage("Could not load saved student records.", "error");
    }
});

try {
    renderStudents();
} catch (error) {
    console.error("Unable to load registered students.", error);
    showMessage("Could not load saved student records.", "error");
}
