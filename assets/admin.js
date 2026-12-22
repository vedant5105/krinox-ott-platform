const SUPABASE_URL = "https://lqgqoqdvvetsgvrfatdz.supabase.co";
const SUPABASE_KEY = "sb_publishable_Gs-7dQ5_D6rFzh36QIWhUA_eQQXkrlR";

const client = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  }
);

const login = document.querySelector("#login");
const dashboard = document.querySelector("#dashboard");
const statusEl = document.querySelector("#status");
const loginButton = document.querySelector("#loginButton");

function showLogin(message = "") {
  login.classList.remove("hidden");
  dashboard.classList.add("hidden");
  statusEl.textContent = message;
}

function showDashboard() {
  login.classList.add("hidden");
  dashboard.classList.remove("hidden");
  statusEl.textContent = "Admin access verified.";
}

async function checkAdmin() {
  statusEl.textContent = "Checking admin access...";

  try {
    const { data: { session }, error } =
      await client.auth.getSession();

    if (error) throw error;

    if (!session) {
      showLogin("Please sign in to continue.");
      return;
    }

    const { data: profile, error: profileError } =
      await client
        .from("profiles")
        .select("is_admin")
        .eq("id", session.user.id)
        .maybeSingle();

    if (profileError) throw profileError;

    if (!profile || profile.is_admin !== true) {
      await client.auth.signOut();
      showLogin("Admin permission not found.");
      return;
    }

    showDashboard();

  } catch (error) {
    showLogin(error.message || "Unable to verify admin access.");
  }
}

document.querySelector("#loginForm")
  .addEventListener("submit", async (event) => {
    event.preventDefault();

    loginButton.disabled = true;
    statusEl.textContent = "Signing in...";

    try {
      const email =
        document.querySelector("#email").value.trim();

      const password =
        document.querySelector("#password").value;

      const { data, error } =
        await client.auth.signInWithPassword({
          email,
          password
        });

      if (error) throw error;

      if (!data.session) {
        throw new Error("Supabase did not create a login session.");
      }

      await checkAdmin();

    } catch (error) {
      showLogin(error.message || "Login failed.");
    } finally {
      loginButton.disabled = false;
    }
  });

document.querySelector("#logoutButton")
  .addEventListener("click", async () => {
    statusEl.textContent = "Signing out...";

    const { error } = await client.auth.signOut();

    if (error) {
      statusEl.textContent = error.message;
      return;
    }

    showLogin("You have signed out.");
  });

client.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_OUT" || !session) {
    showLogin("Please sign in.");
  }
});

checkAdmin();
