/**
 * OrgGotchi - Core Logic
 */

// --- 1. MOCK DATABASE & INITIALIZATION ---
const initialData = {
    users: [
        { id: 1, name: "Officer Joy", role: "officer", xp: 999, missedEvents: 0, attended: 15, inventory: ['hat', 'stick'] },
        { id: 2, name: "Member Alice", role: "member", xp: 120, missedEvents: 0, attended: 3, inventory: [] },
        { id: 3, name: "Member Bob", role: "member", xp: 30, missedEvents: 2, attended: 1, inventory: [] }
    ],
    tasks: [
        { id: 101, title: "Design Event Poster", xpReward: 50, status: "open", assigneeId: null },
        { id: 102, title: "Setup Sound System", xpReward: 80, status: "claimed", assigneeId: 2 },
        { id: 103, title: "Buy Snacks", xpReward: 30, status: "completed", assigneeId: 3 }
    ],
    activeEvent: null 
};

// Migration: Ensure existing DB has inventory array
let rawDB = JSON.parse(localStorage.getItem('orgGotchi_db'));
if (!rawDB) {
    rawDB = initialData;
} else {
    let needsUpdate = false;
    rawDB.users.forEach(u => {
        if (!u.inventory) { u.inventory = []; needsUpdate = true; }
    });
    if (needsUpdate) localStorage.setItem('orgGotchi_db', JSON.stringify(rawDB));
}

// --- 2. CENTRALIZED STATE MANAGER (OBSERVER PATTERN) ---
class Store {
    constructor(initialState) {
        this.state = initialState;
        this.listeners = [];
    }

    subscribe(listener) {
        this.listeners.push(listener);
    }

    notify() {
        this.listeners.forEach(listener => listener(this.state));
    }

    update(updater) {
        updater(this.state);
        localStorage.setItem('orgGotchi_db', JSON.stringify(this.state));
        this.notify();
    }
}

const dbStore = new Store(rawDB);
let currentUser = dbStore.state.users[0];
let totpInterval = null;
let timerInterval = null;

// --- 3. DOM ELEMENTS ---
const roleSwitcher = document.getElementById('role-switcher');
const currentUserDisplay = document.getElementById('current-user-display');
const officerView = document.getElementById('officer-view');
const memberView = document.getElementById('member-view');
const taskList = document.getElementById('task-list');
const leaderboardList = document.getElementById('leaderboard-list');

// --- 4. GLOBAL UI LISTENER ---
// Automatically updates the UI whenever dbStore changes
dbStore.subscribe((state) => {
    if (currentUser) {
        const updatedUser = state.users.find(u => u.id === currentUser.id);
        if (updatedUser) {
            currentUser = updatedUser;
            currentUserDisplay.innerText = `Role: ${currentUser.name} (${currentUser.xp} XP)`;
            renderPersonalMascot();
        }
    }
    renderTasks();
    renderLeaderboard();
});

// --- 5. UI UTILITIES (TOAST) ---
function showToast(message, type = 'success') {
    const toastEl = document.getElementById('appToast');
    const toastMessage = document.getElementById('toastMessage');
    
    // Reset classes and apply pixel-art colors via Bootstrap backgrounds
    toastEl.className = `toast align-items-center text-white border-0 pixel-card bg-${type}`;
    toastMessage.innerText = message;
    
    const toast = new bootstrap.Toast(toastEl);
    toast.show();
}

// --- 6. ROLE MANAGEMENT & UI TOGGLE ---
function switchRole(userId) {
    currentUser = dbStore.state.users.find(u => u.id === parseInt(userId));
    currentUserDisplay.innerText = `Role: ${currentUser.name} (${currentUser.xp} XP)`;

    if (currentUser.role === 'officer') {
        officerView.classList.remove('d-none');
        memberView.classList.add('d-none');
    } else {
        officerView.classList.add('d-none');
        memberView.classList.remove('d-none');
        renderPersonalMascot();
    }
    renderTasks();
}

roleSwitcher.addEventListener('change', (e) => switchRole(e.target.value));

// --- 7. DYNAMIC ATTENDANCE & TOTP SYSTEM ---
function generateToken() {
    return Math.random().toString(36).substring(2, 8).toUpperCase();
}

document.getElementById('btn-start-event').addEventListener('click', () => {
    document.getElementById('btn-start-event').classList.add('d-none');
    document.getElementById('btn-stop-event').classList.remove('d-none');
    tickEvent(); 
    totpInterval = setInterval(tickEvent, 15000);
});

function tickEvent() {
    const newToken = generateToken();
    dbStore.update(state => {
        state.activeEvent = {
            token: newToken,
            expiresAt: Date.now() + 15000 
        };
    });

    document.getElementById('totp-display').innerText = newToken;
    
    let timeLeft = 15;
    const bar = document.getElementById('totp-timer-bar');
    clearInterval(timerInterval);
    
    timerInterval = setInterval(() => {
        timeLeft -= 0.1;
        const percentage = (timeLeft / 15) * 100;
        bar.style.width = `${percentage}%`;
        if (timeLeft <= 0) clearInterval(timerInterval);
    }, 100);
}

document.getElementById('btn-stop-event').addEventListener('click', () => {
    clearInterval(totpInterval);
    clearInterval(timerInterval);
    
    dbStore.update(state => {
        state.activeEvent = null;
    });
    
    document.getElementById('totp-display').innerText = "---";
    document.getElementById('btn-start-event').classList.remove('d-none');
    document.getElementById('btn-stop-event').classList.add('d-none');
    document.getElementById('totp-timer-bar').style.width = "100%";
});

document.getElementById('btn-submit-attendance').addEventListener('click', () => {
    const inputToken = document.getElementById('attendance-token-input').value.trim().toUpperCase();
    const feedback = document.getElementById('attendance-feedback');
    let success = false;
    
    dbStore.update(state => {
        if (state.activeEvent && state.activeEvent.token === inputToken && Date.now() < state.activeEvent.expiresAt) {
            const userIndex = state.users.findIndex(u => u.id === currentUser.id);
            state.users[userIndex].attended += 1;
            state.users[userIndex].missedEvents = 0; 
            state.users[userIndex].xp += 20; 
            success = true;
        }
    });

    if (success) {
        feedback.innerHTML = `<span class="text-success fw-bold">Success! Mascot Fed! (+20 XP)</span>`;
        showToast("Attendance logged! +20 XP", "success");
    } else {
        feedback.innerHTML = `<span class="text-danger fw-bold">Invalid or expired token!</span>`;
    }
    
    setTimeout(() => { feedback.innerHTML = ''; }, 3000);
});

// --- 8. GAMIFICATION: MASCOT & SHOP SYSTEM ---

window.buyItem = function(item, cost) {
    let success = false;
    
    dbStore.update((state) => {
        const user = state.users.find(u => u.id === currentUser.id);
        
        if (user.inventory.includes(item)) {
            showToast("You already own this item!", "warning");
            return;
        }

        if (user.xp >= cost) {
            user.xp -= cost;
            user.inventory.push(item);
            success = true;
        } else {
            showToast(`Not enough XP! You need ${cost} XP.`, "danger");
        }
    });

    if (success) {
        showToast(`Successfully purchased: ${item}!`, "success");
    }
};

window.resetMascot = function() {
    // Check if the inventory is already empty to avoid unnecessary clicks
    if (currentUser.inventory.length === 0) {
        showToast("Your mascot isn't wearing anything!", "warning");
        return;
    }

    // Double-check before wiping their hard-earned items
    if (confirm("Are you sure you want to remove all clothes and accessories? You will have to buy them again!")) {
        dbStore.update((state) => {
            const user = state.users.find(u => u.id === currentUser.id);
            user.inventory = []; // Clears all purchases
        });
        showToast("Mascot reset! A fresh start.", "success");
    }
};

window.feedMascot = function(cost) {
    let success = false;

    dbStore.update((state) => {
        const user = state.users.find(u => u.id === currentUser.id);

        if (user.missedEvents === 0) {
            showToast("Your mascot is already full and happy!", "warning");
            return;
        }

        if (user.xp >= cost) {
            user.xp -= cost;
            user.missedEvents = 0; 
            success = true;
        } else {
            showToast(`Not enough XP to buy food! You need ${cost} XP.`, "danger");
        }
    });

    if (success) {
        showToast("Mascot fed! They are happy again.", "success");
    }
};

function getMascotHTML(user) {
    const statusClass = user.missedEvents > 0 ? 'mascot-sad' : '';
    const hatClass = user.inventory && user.inventory.includes('hat') ? 'has-hat' : '';
    const stickClass = user.inventory && user.inventory.includes('stick') ? 'has-stick' : '';
    const bowClass = user.inventory && user.inventory.includes('bow') ? 'has-bow' : '';
    const blushClass = user.inventory && user.inventory.includes('blush') ? 'has-blush' : '';
    const glassesClass = user.inventory && user.inventory.includes('glasses') ? 'has-glasses' : '';
    const crownClass = user.inventory && user.inventory.includes('crown') ? 'has-crown' : '';

    return `
        <div class="mascot-stage ${statusClass} ${hatClass} ${stickClass} ${bowClass} ${blushClass} ${glassesClass} ${crownClass}">
            <div class="mascot-base">
                <div class="acc-hat"></div>
                <div class="acc-crown"></div>
                <div class="acc-bow"></div>
                <div class="acc-blush"></div>
                <div class="acc-glasses"></div>
                <div class="mascot-eyes"></div>
                <div class="mascot-mouth"></div>
                <div class="acc-stick"></div>
            </div>
        </div>
    `;
}

function renderPersonalMascot() {
    const stage = document.getElementById('mascot-stage');
    const statusText = document.getElementById('mascot-status-text');
    
    // Safety check just in case Member View isn't active
    if(!stage) return; 

    stage.innerHTML = getMascotHTML(currentUser);
    
    if (currentUser.missedEvents > 0) {
        statusText.innerText = "Status: Hungry/Sleepy...";
        statusText.className = "text-secondary fw-bold";
    } else {
        statusText.innerText = "Status: Happy & Fed!";
        statusText.className = "text-success fw-bold";
    }
}

// --- 9. TASK DASHBOARD ---
function renderTasks() {
    const state = dbStore.state;
    taskList.innerHTML = '';

    const tasksHTML = state.tasks.map(task => {
        let actionButton = '';

        if (currentUser.role === 'member') {
            if (task.status === 'open') {
                actionButton = `<button class="btn btn-pixel btn-sm btn-primary w-100" onclick="claimTask(${task.id})">Claim Task</button>`;
            } else if (task.status === 'claimed' && task.assigneeId === currentUser.id) {
                actionButton = `<span class="badge bg-warning text-dark w-100 p-2">Pending Approval</span>`;
            } else {
                actionButton = `<span class="badge bg-secondary w-100 p-2">${task.status.toUpperCase()}</span>`;
            }
        } else if (currentUser.role === 'officer') {
            if (task.status === 'claimed') {
                const assigneeName = state.users.find(u => u.id === task.assigneeId)?.name || 'Unknown';
                actionButton = `<button class="btn btn-pixel btn-sm btn-success w-100" onclick="approveTask(${task.id})">Approve ${assigneeName}</button>`;
            } else {
                actionButton = `<span class="badge bg-secondary w-100 p-2">${task.status.toUpperCase()}</span>`;
            }
        }

        return `
            <div class="col-md-6 col-lg-4">
                <div class="card pixel-card h-100">
                    <div class="card-body">
                        <h6 class="card-title">${task.title}</h6>
                        <p class="card-text small text-muted">Reward: ${task.xpReward} XP</p>
                        ${actionButton}
                    </div>
                </div>
            </div>
        `;
    }).join('');

    taskList.innerHTML = tasksHTML || '<p>No tasks available.</p>';
}

document.getElementById('btn-add-task').addEventListener('click', () => {
    const title = document.getElementById('new-task-title').value;
    const xp = parseInt(document.getElementById('new-task-xp').value);
    
    if (!title || isNaN(xp)) {
        showToast("Fill out task details correctly.", "danger");
        return;
    }

    dbStore.update(state => {
        state.tasks.push({
            id: Date.now(),
            title,
            xpReward: xp,
            status: 'open',
            assigneeId: null
        });
    });
    
    document.getElementById('new-task-title').value = '';
    document.getElementById('new-task-xp').value = '';
    showToast("New task posted!", "success");
});

window.claimTask = function(taskId) {
    dbStore.update(state => {
        const task = state.tasks.find(t => t.id === taskId);
        if (task) {
            task.status = 'claimed';
            task.assigneeId = currentUser.id;
        }
    });
    showToast("Task claimed!", "success");
};

window.approveTask = function(taskId) {
    dbStore.update(state => {
        const task = state.tasks.find(t => t.id === taskId);
        if (task) {
            task.status = 'completed';
            const user = state.users.find(u => u.id === task.assigneeId);
            if(user) {
                user.xp += task.xpReward;
            }
        }
    });
    showToast("Task approved! XP awarded.", "success");
};

// --- 10. LEADERBOARD ---
function renderLeaderboard() {
    const state = dbStore.state;
    
    const leaderboardHTML = state.users
        .filter(user => user.role === 'member')
        .sort((a, b) => b.xp - a.xp) 
        .reduce((htmlString, user, index) => {
            const rank = index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : `#${index + 1}`;
            return htmlString + `
                <div class="leaderboard-item">
                    <span class="fs-4">${rank}</span>
                    <div class="mini-mascot-container">
                        ${getMascotHTML(user)}
                    </div>
                    <div class="flex-grow-1">
                        <strong>${user.name}</strong><br>
                        <small>${user.xp} XP</small>
                    </div>
                </div>
            `;
        }, '');

    leaderboardList.innerHTML = leaderboardHTML;
}

// --- 11. INITIAL BOOTSTRAP ---
switchRole(currentUser.id);
renderLeaderboard();