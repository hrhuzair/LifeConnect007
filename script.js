const API_BASE =
    window.LIFE_CONNECT_API_BASE ||
    document.querySelector('meta[name="api-base"]')?.content ||
    (window.location.protocol === "file:" ? "http://127.0.0.1:5000" : window.location.origin);

const STORAGE_KEYS = {
    donors: "lifeConnect_myDonors_v1",
    requests: "lifeConnect_myRequests_v1",
};

function readLocalList(key) {
    try {
        const raw = localStorage.getItem(key);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function writeLocalList(key, list) {
    try {
        localStorage.setItem(key, JSON.stringify(list));
    } catch (err) {
        console.error("localStorage write failed:", err);
    }
}

async function apiFetch(path, options = {}, timeoutMs = 10000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const res = await fetch(`${API_BASE}${path}`, {
            ...options,
            signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error(data.error || `Request failed (${res.status})`);
        }
        return data;
    } catch (err) {
        if (err.name === "AbortError") {
            throw new Error("Server timed out. Check Supabase pooler / network.");
        }
        if (err instanceof TypeError) {
            throw new Error(`Cannot reach backend at ${API_BASE}. Start Flask (python app.py).`);
        }
        throw err;
    } finally {
        clearTimeout(timer);
    }
}

function setBanner(text, state = "info") {
    const banner = document.getElementById("apiBanner");
    if (!banner) return;
    if (state === "ok") {
        banner.style.display = "none";
        return;
    }
    banner.style.display = "block";
    banner.textContent = text;
    banner.className = `banner banner-${state}`;
}

function renderMyRecordedDonors() {
    const container = document.getElementById("myRecordedDonors");
    if (!container) return;
    const mine = readLocalList(STORAGE_KEYS.donors);
    container.innerHTML = "";

    if (!mine.length) {
        container.innerHTML = `<p class="empty-msg">No donors recorded from this browser yet.</p>`;
        return;
    }

    mine.forEach((d) => {
        const card = document.createElement("div");
        card.className = "donor-card recorded-card";
        card.innerHTML = `
            <span class="pill">Recorded by You</span>
            <h4>${d.name} (${d.bloodGroup})</h4>
            <p><strong>City:</strong> ${d.city}</p>
            <p><strong>Phone:</strong> ${d.phone}</p>
        `;
        container.appendChild(card);
    });
}

function renderMyRecordedRequests() {
    const container = document.getElementById("myRecordedRequests");
    if (!container) return;
    const mine = readLocalList(STORAGE_KEYS.requests);
    container.innerHTML = "";

    if (!mine.length) {
        container.innerHTML = `<p class="empty-msg">No blood requests recorded from this browser yet.</p>`;
        return;
    }

    mine.forEach((r) => {
        const card = document.createElement("div");
        card.className = "donor-card recorded-card";
        card.innerHTML = `
            <span class="pill">Recorded by You</span>
            <h4>${r.patientName} (${r.bloodGroup}) • ${r.status || "OPEN"}</h4>
            <p><strong>Hospital:</strong> ${r.hospitalName}</p>
            <p><strong>Location:</strong> ${r.hospitalLocation}</p>
        `;
        container.appendChild(card);
    });
}

document.addEventListener("DOMContentLoaded", async () => {
    // Health check (only shows banner on error; hides when connected)
    try {
        await apiFetch("/api/health");
        setBanner("", "ok");
    } catch (err) {
        setBanner(err.message, "error");
    }

    // 1. Dashboard counts + 2 extra click buttons (index.html)
    const donorCountEl = document.getElementById("donorCount");
    const requestCountEl = document.getElementById("requestCount");
    const bloodGroupCountEl = document.getElementById("bloodGroupCount");

    if (donorCountEl && requestCountEl) {
        try {
            const stats = await apiFetch("/api/stats");
            donorCountEl.textContent = stats.donorsCount ?? 0;
            requestCountEl.textContent = stats.requestsCount ?? 0;
            if (bloodGroupCountEl && stats.bloodGroupsCount != null) {
                bloodGroupCountEl.textContent = stats.bloodGroupsCount;
            }
        } catch (err) {
            setBanner(err.message, "error");
        }
    }

    const btnRegistered = document.getElementById("btnTotalRegisteredDonors");
    const outRegistered = document.getElementById("totalRegisteredDonorsOutput");
    if (btnRegistered && outRegistered) {
        btnRegistered.addEventListener("click", async () => {
            outRegistered.textContent = "Loading...";
            try {
                const data = await apiFetch("/api/donors/count");
                outRegistered.textContent = `Total Registered: ${data.totalRegisteredDonors} (Available: ${data.availableDonors})`;
            } catch (err) {
                outRegistered.textContent = err.message;
            }
        });
    }

    const btnRequested = document.getElementById("btnTotalRequestedDonors");
    const outRequested = document.getElementById("totalRequestedDonorsOutput");
    if (btnRequested && outRequested) {
        btnRequested.addEventListener("click", async () => {
            outRequested.textContent = "Loading...";
            try {
                const data = await apiFetch("/api/requests/count");
                outRequested.textContent = `Total Requested: ${data.totalRequestedDonors} (Open: ${data.openRequests})`;
            } catch (err) {
                outRequested.textContent = err.message;
            }
        });
    }

    // 2. Donor Registration + Separate "Your Recorded" block (register.html)
    const donorForm = document.getElementById("donorForm");
    renderMyRecordedDonors();

    const clearDonorsBtn = document.getElementById("clearMyDonorsBtn");
    if (clearDonorsBtn) {
        clearDonorsBtn.addEventListener("click", () => {
            localStorage.removeItem(STORAGE_KEYS.donors);
            renderMyRecordedDonors();
        });
    }

    if (donorForm) {
        donorForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const msg = document.getElementById("donorMessage");

            const payload = {
                name: document.getElementById("donorName").value.trim(),
                phone: document.getElementById("donorPhone").value.trim(),
                bloodGroup: document.getElementById("donorBloodGroup").value,
                city: document.getElementById("donorCity").value.trim(),
            };

            try {
                const data = await apiFetch("/api/donors", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload),
                });

                const mine = readLocalList(STORAGE_KEYS.donors);
                mine.unshift(data);
                writeLocalList(STORAGE_KEYS.donors, mine);
                renderMyRecordedDonors();

                if (msg) {
                    msg.className = "status-msg status-ok";
                    msg.textContent = `Thank you, ${data.name}! Registered as ${data.bloodGroup} in ${data.city}.`;
                }
                donorForm.reset();
            } catch (err) {
                if (msg) {
                    msg.className = "status-msg status-err";
                    msg.textContent = err.message;
                }
            }
        });
    }

    // 3. Open Requests List (request.html)
    const requestsList = document.getElementById("requestsList");
    renderMyRecordedRequests();

    const clearRequestsBtn = document.getElementById("clearMyRequestsBtn");
    if (clearRequestsBtn) {
        clearRequestsBtn.addEventListener("click", () => {
            localStorage.removeItem(STORAGE_KEYS.requests);
            renderMyRecordedRequests();
        });
    }

    async function loadRequests() {
        if (!requestsList) return;
        try {
            const items = await apiFetch("/api/requests");
            requestsList.innerHTML = "";
            if (!items.length) {
                requestsList.innerHTML = `<p class="empty-msg">No open requests right now.</p>`;
                return;
            }
            items.forEach((req) => {
                const card = document.createElement("div");
                card.className = "donor-card";
                card.innerHTML = `
                    <h4>${req.patientName} (${req.bloodGroup}) • ${req.status}</h4>
                    <p><strong>Hospital:</strong> ${req.hospitalName}</p>
                    <p><strong>Location:</strong> ${req.hospitalLocation}</p>
                `;
                requestsList.appendChild(card);
            });
        } catch (err) {
            requestsList.innerHTML = `<p class="error-msg">${err.message}</p>`;
        }
    }

    // 4. Emergency Request + Matched Donors + Separate "Your Recorded" block
    const requestForm = document.getElementById("requestForm");
    const matchedResults = document.getElementById("matchedResults");

    if (requestsList) {
        await loadRequests();
    }

    if (requestForm) {
        requestForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const msg = document.getElementById("requestMessage");

            const payload = {
                patientName: document.getElementById("patientName").value.trim(),
                hospitalName: document.getElementById("hospitalName").value.trim(),
                bloodGroup: document.getElementById("requiredBloodGroup").value,
                location: document.getElementById("hospitalLocation").value.trim(),
            };

            try {
                const data = await apiFetch("/api/requests", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload),
                });

                const reqInfo = data.request || payload;
                const mine = readLocalList(STORAGE_KEYS.requests);
                mine.unshift(reqInfo);
                writeLocalList(STORAGE_KEYS.requests, mine);
                renderMyRecordedRequests();

                if (msg) {
                    msg.className = "status-msg status-ok";
                    msg.textContent = `Request logged for ${reqInfo.patientName} (${reqInfo.bloodGroup}) at ${reqInfo.hospitalName}.`;
                }

                if (matchedResults) {
                    const donors = data.matchedDonors || [];
                    matchedResults.innerHTML = "";
                    if (!donors.length) {
                        matchedResults.innerHTML = `<p class="empty-msg">No compatible donors found in ${reqInfo.hospitalLocation || payload.location}.</p>`;
                    } else {
                        donors.forEach((d) => {
                            const card = document.createElement("div");
                            card.className = "donor-card";
                            card.innerHTML = `
                                <h4>${d.name} (${d.bloodGroup}) ${d.isExactMatch ? "• Exact" : "• Compatible"}</h4>
                                <p><strong>City:</strong> ${d.city}</p>
                                <p><strong>Phone:</strong> ${d.phone}</p>
                            `;
                            matchedResults.appendChild(card);
                        });
                    }
                }
                requestForm.reset();
                await loadRequests();
            } catch (err) {
                if (msg) {
                    msg.className = "status-msg status-err";
                    msg.textContent = err.message;
                }
            }
        });
    }

    // 5. Find Donors (find.html)
    const searchForm = document.getElementById("searchForm");
    const donorResults = document.getElementById("donorResults");

    async function loadDonors(city = "", bloodGroup = "") {
        if (!donorResults) return;
        const params = new URLSearchParams();
        if (city) params.set("city", city);
        if (bloodGroup) params.set("bloodGroup", bloodGroup);

        try {
            const list = await apiFetch(`/api/donors?${params.toString()}`);
            donorResults.innerHTML = "";
            if (!list.length) {
                donorResults.innerHTML = `<p class="empty-msg">No matching donors found.</p>`;
                return;
            }
            list.forEach((donor) => {
                const card = document.createElement("div");
                card.className = "donor-card";
                card.innerHTML = `
                    <h4>${donor.name} (${donor.bloodGroup})</h4>
                    <p><strong>City:</strong> ${donor.city}</p>
                    <p><strong>Phone:</strong> ${donor.phone}</p>
                `;
                donorResults.appendChild(card);
            });
        } catch (err) {
            donorResults.innerHTML = `<p class="error-msg">${err.message}</p>`;
        }
    }

    if (searchForm && donorResults) {
        loadDonors();
        searchForm.addEventListener("submit", (e) => {
            e.preventDefault();
            const city = document.getElementById("searchCity").value.trim();
            const bloodGroup = document.getElementById("searchBloodGroup").value;
            loadDonors(city, bloodGroup);
        });
    }
});