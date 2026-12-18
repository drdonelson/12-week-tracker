const headings = {
  signin: 'Sign in', invite: 'Accept invitation', recovery: 'Reset password',
  request: 'Request a reset code', password: 'Set your password', signup: 'Create an account',
  verify: 'Verify your email',
};

export function renderAuth(main, client, { publicSignup = false, returnTo = './' } = {}) {
  let mode = 'signin';
  let busy = false;
  let email = '';
  const offered = ['signin', 'invite', 'request', 'recovery', ...(publicSignup ? ['signup', 'verify'] : [])];

  function draw(message = '') {
    const code = ['invite', 'recovery', 'verify'].includes(mode);
    const password = ['signin', 'password', 'signup'].includes(mode);
    main.innerHTML = `<h1>${headings[mode]}</h1>
      <p class="muted">Your account synchronizes a private workspace across devices.</p>
      <section class="panel"><form class="form-fields">
        ${mode === 'password' ? '' : '<label class="field">Email<input name="email" type="email" autocomplete="username" required></label>'}
        ${code ? '<label class="field">Code from your email<input name="token" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" required></label>' : ''}
        ${password ? `<label class="field">${mode === 'signin' ? 'Password' : 'New password'}
          <input name="password" type="password" autocomplete="${mode === 'signin' ? 'current-password' : 'new-password'}" ${mode === 'signin' ? '' : 'minlength="12"'} required></label>` : ''}
        <p role="status" id="auth-message"></p>
        <div class="flex gap"><button class="primary">${headings[mode]}</button></div>
      </form><div class="flex gap">${mode === 'password' ? '' : offered.filter((item) => item !== mode)
        .map((item) => `<button type="button" data-auth-mode="${item}">${headings[item]}</button>`).join('')}</div></section>
      <p class="muted">The guest vault is encrypted with your passphrase and stays in this browser. Cloud sync stores your workspace with Supabase and keeps a readable offline copy on this device.</p>
      <div class="flex gap"><a href="?mode=guest">Open guest vault</a><a href="./legacy.html">Open guest checklist</a></div>`;
    const form = main.querySelector('form');
    const detail = main.querySelector('#auth-message');
    detail.textContent = message;
    if (form.elements.email) form.elements.email.value = email;
    main.querySelectorAll('[data-auth-mode]').forEach((button) => {
      button.onclick = () => {
        if (busy) return;
        email = form.elements.email.value.trim();
        mode = button.dataset.authMode;
        draw();
      };
    });
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (busy) return;
      const button = form.querySelector('button');
      const values = new FormData(form);
      const newPassword = values.get('password');
      email = values.get('email')?.trim() ?? email;
      busy = button.disabled = true;
      detail.textContent = '';
      try {
        let result;
        if (mode === 'signin') {
          result = await client.auth.signInWithPassword({ email, password: newPassword });
        } else if (mode === 'password') {
          result = await client.auth.updateUser({ password: newPassword });
        } else if (mode === 'request') {
          await client.auth.resetPasswordForEmail(email);
          mode = 'recovery';
          draw('If the address has an account, a reset code will arrive by email.');
          return;
        } else if (mode === 'signup') {
          result = await client.auth.signUp({ email, password: newPassword });
          if (result.error) throw result.error;
          mode = 'verify';
          draw('Enter the verification code sent to your email.');
          return;
        } else {
          const type = mode === 'verify' ? 'email' : mode;
          result = await client.auth.verifyOtp({ email, token: values.get('token'), type });
          if (!result.error && type !== 'email') {
            mode = 'password';
            draw('Use at least 12 characters.');
            return;
          }
        }
        if (result.error) throw result.error;
        location.replace(returnTo);
      } catch (error) {
        detail.textContent = error.message;
      } finally {
        busy = button.disabled = false;
      }
    };
  }
  draw();
}
