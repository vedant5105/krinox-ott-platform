const SUPABASE_URL = "https://lqgqoqdvvetsgvrfatdz.supabase.co";
const SUPABASE_KEY = "sb_publishable_Gs-7dQ5_D6rFzh36QIWhUA_eQQXkrlR";

const client = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY
);

const login = document.querySelector("#login");
const dashboard = document.querySelector("#dashboard");
const statusEl = document.querySelector("#status");
const loginButton = document.querySelector("#loginButton");

async function checkAdmin() {
  statusEl.textContent = "Checking account...";

  try {
    const { data: { user }, error } = await client.auth.getUser();

    if (error) throw error;

    if (!user) {
      login.classList.remove("hidden");
      dashboard.classList.add("hidden");
      statusEl.textContent = "Please sign in.";
      return;
    }

    const { data, error: profileError } = await client
      .from("profiles")
      .select("is_admin")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) throw profileError;

    if (!data || data.is_admin !== true) {
      await client.auth.signOut();
      throw new Error("Admin permission not found.");
    }

    login.classList.add("hidden");
    dashboard.classList.remove("hidden");
    statusEl.textContent = "Admin access verified.";
  } catch (error) {
    login.classList.remove("hidden");
    dashboard.classList.add("hidden");
    statusEl.textContent = error.message || "Login check failed.";
  }
}

document.querySelector("#loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  loginButton.disabled = true;
  statusEl.textContent = "Signing in...";

  try {
    const email = document.querySelector("#email").value.trim();
    const password = document.querySelector("#password").value;

    const { error } = await client.auth.signInWithPassword({
      email,
      password
    });

    if (error) throw error;

    await checkAdmin();
  } catch (error) {
    statusEl.textContent = error.message || "Login failed.";
  } finally {
    loginButton.disabled = false;
  }
});

document.querySelector("#logoutButton").addEventListener("click", async () => {
  await client.auth.signOut();
  await checkAdmin();
});

checkAdmin();
