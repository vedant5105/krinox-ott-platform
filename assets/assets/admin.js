

const SUPABASE_URL =
  "https://lqgqoqdvvetsgvrfatdz.supabase.co";

const SUPABASE_KEY =
  "sb_publishable_Gs-7dQ5_D6rFzh36QIWhUA_eQQXkrlR";

const client = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY
);

const login = document.querySelector("#login");
const dashboard = document.querySelector("#dashboard");
const statusEl = document.querySelector("#status");
const loginButton = document.querySelector("#loginButton");

async function checkAdmin() {
  const { data: { user }, error } =
    await client.auth.getUser();

  if (error || !user) {
    login.classList.remove("hidden");
    dashboard.classList.add("hidden");
    return;
  }

  const { data: profile, error: profileError } =
    await client
      .from("profiles")
      .select("is_admin")
      .eq("id", user.id)
      .maybeSingle();

  if (profileError || !profile || profile.is_admin !== true) {
    await client.auth.signOut();
    login.classList.remove("hidden");
    dashboard.classList.add("hidden");
    statusEl.textContent = "Admin permission not found.";
    return;
  }

  login.classList.add("hidden");
  dashboard.classList.remove("hidden");
  statusEl.textContent = "Welcome, admin.";
}

document.querySelector("#loginForm")
  .addEventListener("submit", async (event) => {
    event.preventDefault();
    loginButton.disabled = true;
    statusEl.textContent = "Signing in...";

    const email = document.querySelector("#email").value.trim();
    const password = document.querySelector("#password").value;

    const { error } = await client.auth.signInWithPassword({
      email,
      password
    });

    if (error) {
      statusEl.textContent = error.message;
    } else {
      await checkAdmin();
    }

    loginButton.disabled = false;
  });

document.querySelector("#logoutButton")
  .addEventListener("click", async () => {
    await client.auth.signOut();
    statusEl.textContent = "Signed out.";
    await checkAdmin();
  });

client.auth.onAuthStateChange(() => {
  setTimeout(checkAdmin, 0);
});

checkAdmin();
