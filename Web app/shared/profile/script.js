'use strict';

const profileRoleLabels = {
    officer: 'Officer',
    supervisor: 'Supervisor',
    administrator: 'Administrator',
    mobile_walk_ins: 'Mobile walk-ins'
};
const displayRoleLabels = new Map([
    ['officer', 'Officer'],
    ['supervising_in_charge', 'Supervising in-charge']
]);
const accountEditor = document.getElementById('account-edit');
const accountEditTrigger = document.getElementById('account-edit-open');
const accountEditForm = document.getElementById('account-edit-form');
const accountNameInput = document.getElementById('account-edit-name');
const accountRoleInput = document.getElementById('account-edit-role');
const accountEditError = document.getElementById('account-edit-error');
const accountEditStatus = document.getElementById('account-edit-status');
const officeSelect = document.getElementById('profile-office-select');
const officeStatus = document.getElementById('profile-office-status');
let savingOffice = false;
let accountActivityPending = false;
let accountActivityInitialized = false;
const seenAccountActivityIds = new Set();
const accountActivityAlerts = [];
const accountActivityAlert = document.getElementById('account-activity-alert');
const accountActivityAlertMessage = document.getElementById('account-activity-alert-message');
const accountActivityAlertError = document.getElementById('account-activity-alert-error');
const accountActivityAlertAcknowledge = document.getElementById('account-activity-alert-acknowledge');
const accountActivityPanel = document.querySelector('.account-activity');
const accountActivityList = document.getElementById('account-activity-list');
const accountActivityError = document.getElementById('account-activity-error');
const accountActivityDateInput = document.getElementById('account-activity-date');
const accountActivityDate = new Intl.DateTimeFormat('sv-SE', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Manila'
});
let accountActivityEntries = [];
let currentAccountActivityAlertId = null;
let acknowledgingAccountActivity = false;
const accountActivityTime = new Intl.DateTimeFormat('en-PH', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila'
});
accountActivityDateInput.value = accountActivityDate.format(new Date());

async function refreshAccountActivity() {
    const userId = window.ProtectCurrentUser?.id;
    if (!window.ProtectAuthReady || !userId || accountActivityPending) return;
    accountActivityPending = true;
    try {
        const { data, error } = await window.ProtectAuth.client.rpc('account_access_activity');
        if (window.ProtectCurrentUser?.id !== userId) return;
        if (error || !Array.isArray(data)) throw error || new Error('Account activity is unavailable.');
        accountActivityEntries = data;
        renderAccountActivity(data);
        queueAccountActivityAlerts(data);
    } catch (error) {
        console.error('Unable to load account activity.', error);
        const missingDatabaseSetup = ['PGRST202', '42883', '42P01', '42703'].includes(error?.code);
        const message = missingDatabaseSetup
            ? 'Activity setup is missing. Apply all account activity migrations in Supabase.'
            : 'Could not load activity. Check the Supabase connection and try again.';
        accountActivityPanel.hidden = false;
        accountActivityList.hidden = true;
        accountActivityError.textContent = message;
        accountActivityError.hidden = false;
    } finally {
        accountActivityPending = false;
    }
}

function renderAccountActivity(entries) {
    accountActivityError.hidden = true;
    const selectedDate = accountActivityDateInput.value;
    const officeName = office => ({
        unassigned: 'Unassigned',
        digos: 'Digos',
        davao: 'Davao',
        tagum: 'Tagum',
        bansalan: 'Bansalan'
    })[office] || office;
    let hasActivity = false;
    const items = entries.flatMap(entry => {
        if (!['sign_in_attempt', 'office_change_attempt'].includes(entry.event_type)) return [];
        const timestamp = Date.parse(entry.created_at);
        if (!Number.isFinite(timestamp)) return [];
        hasActivity = true;
        if (selectedDate && accountActivityDate.format(timestamp) !== selectedDate) return [];
        const item = document.createElement('li');
        const isSignIn = entry.event_type === 'sign_in_attempt';
        const isMobile = entry.client_platform === 'mobile';
        const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        icon.setAttribute('viewBox', '0 0 24 24');
        icon.setAttribute('aria-hidden', 'true');
        const iconType = isMobile
            ? (isSignIn ? 'is-mobile-sign-in' : 'is-mobile-office')
            : (isSignIn ? 'is-sign-in' : 'is-office');
        icon.classList.add('account-activity-icon', iconType);
        const iconPaths = isMobile
            ? (isSignIn
                ? ['M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z', 'M10 18h4', 'M9 10h7', 'm13 7 3 3-3 3']
                : ['M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z', 'M10 18h4', 'm12 6 3 2v3c0 2-3 4-3 4s-3-2-3-4V8l3-2Z'])
            : (isSignIn
                ? ['M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z', 'M12 8v4', 'M12 16h.01']
                : ['m12 2 9 5-9 5-9-5 9-5Z', 'm3 12 9 5 9-5', 'm3 17 9 5 9-5']);
        iconPaths.forEach(pathData => {
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path.setAttribute('d', pathData);
            icon.append(path);
        });

        const content = document.createElement('div');
        content.className = 'account-activity-content';
        const title = document.createElement('strong');
        const officeTransfer = Boolean(entry.source_office && entry.target_office);
        title.textContent = isSignIn
            ? (entry.account_exists === false
                ? `${isMobile ? 'Mobile ' : ''}unknown email tried to sign in`
                : entry.account_exists === true
                    ? `${isMobile ? 'Mobile ' : ''}account sign-in attempt`
                    : `${isMobile ? 'Mobile ' : ''}sign-in attempt`)
            : `${isMobile ? 'Mobile ' : ''}${officeTransfer ? 'office transfer completed' : 'office change attempt'}`;
        content.append(title);

        const detailText = isSignIn ? entry.attempted_email : officeTransfer
            ? [entry.actor_email, `${officeName(entry.source_office) || 'Unassigned'} to ${officeName(entry.target_office)}`]
                .filter(Boolean).join(' · ')
            : [entry.actor_email, entry.details].filter(Boolean).join(' · ');
        if (detailText) {
            const detail = document.createElement('span');
            detail.className = 'activity-detail';
            detail.textContent = detailText;
            content.append(detail);
        }

        const time = document.createElement('time');
        time.dateTime = entry.created_at;
        time.textContent = accountActivityTime.format(timestamp);
        item.append(icon, content, time);
        return [item];
    });
    if (hasActivity && items.length === 0) {
        const emptyState = document.createElement('li');
        emptyState.className = 'account-activity-empty';
        emptyState.textContent = selectedDate ? 'No activity on this date.' : 'No activity to show.';
        items.push(emptyState);
    }
    accountActivityList.replaceChildren(...items);
    accountActivityList.hidden = !hasActivity;
    accountActivityPanel.hidden = !hasActivity;
}

accountActivityDateInput.addEventListener('change', () => renderAccountActivity(accountActivityEntries));

function queueAccountActivityAlerts(entries) {
    const newEvents = entries.filter(entry =>
        entry.id && !entry.acknowledged && !seenAccountActivityIds.has(entry.id));
    if (!accountActivityInitialized) {
        newEvents.forEach(entry => seenAccountActivityIds.add(entry.id));
        accountActivityInitialized = true;
        const startupThreshold = Date.now() - 24 * 60 * 60 * 1000;
        newEvents.reverse().forEach(entry => {
            const timestamp = Date.parse(entry.created_at);
            if (!Number.isFinite(timestamp) || timestamp < startupThreshold) return;
            enqueueAccountActivityAlert(entry);
        });
        showNextAccountActivityAlert();
        return;
    }

    newEvents.reverse().forEach(entry => {
        seenAccountActivityIds.add(entry.id);
        enqueueAccountActivityAlert(entry);
    });
    showNextAccountActivityAlert();
}

function enqueueAccountActivityAlert(entry) {
    if (entry.event_type === 'sign_in_attempt') {
        const signInType = entry.account_exists === false
            ? 'Unknown email sign-in attempt'
            : 'Account sign-in attempt';
        const platform = entry.client_platform === 'mobile' ? ' from the mobile app' : '';
        accountActivityAlerts.push({
            id: entry.id,
            message: `${signInType}${platform}: ${entry.attempted_email}`
        });
    } else if (entry.event_type === 'office_change_attempt') {
        const officeName = office => ({
            unassigned: 'Unassigned',
            digos: 'Digos',
            davao: 'Davao',
            tagum: 'Tagum',
            bansalan: 'Bansalan'
        })[office] || office;
        const message = entry.source_office && entry.target_office
            ? `${entry.actor_email || 'A signed-in user'} transferred from ${officeName(entry.source_office) || 'an unassigned office'} to ${officeName(entry.target_office)}.`
            : `${entry.actor_email || 'A signed-in user'} is trying to change their assigned office to ${entry.details}.`;
        accountActivityAlerts.push({
            id: entry.id,
            message: `${message}${entry.client_platform === 'mobile' ? ' (mobile app)' : ''}`
        });
    }
}

function showNextAccountActivityAlert() {
    if (accountActivityAlert.open || !accountActivityAlerts.length) return;
    const nextAlert = accountActivityAlerts.shift();
    currentAccountActivityAlertId = nextAlert.id;
    accountActivityAlertMessage.textContent = nextAlert.message;
    accountActivityAlertError.hidden = true;
    accountActivityAlert.showModal();
}

accountActivityAlertAcknowledge.addEventListener('click', async () => {
    if (acknowledgingAccountActivity || !currentAccountActivityAlertId) return;
    acknowledgingAccountActivity = true;
    accountActivityAlertAcknowledge.disabled = true;
    accountActivityAlertError.hidden = true;
    try {
        const { error } = await window.ProtectAuth.client.rpc('acknowledge_account_access_event', {
            requested_event_id: currentAccountActivityAlertId
        });
        if (error) throw error;
        accountActivityAlert.close();
    } catch (error) {
        console.error('Unable to acknowledge account activity.', error);
        accountActivityAlertError.textContent = 'Could not save this acknowledgment. Please try again.';
        accountActivityAlertError.hidden = false;
    } finally {
        acknowledgingAccountActivity = false;
        accountActivityAlertAcknowledge.disabled = false;
    }
});

accountActivityAlert.addEventListener('close', () => {
    currentAccountActivityAlertId = null;
    showNextAccountActivityAlert();
});
accountActivityAlert.addEventListener('cancel', event => event.preventDefault());

function renderOfficePreference() {
    const user = window.ProtectCurrentUser;
    const office = user?.user_metadata?.profile_office;
    const optionExists = Array.from(officeSelect.options).some(option => !option.disabled && option.value === office);
    officeSelect.value = optionExists ? office : '';
    officeSelect.disabled = !user || savingOffice;
}

officeSelect.addEventListener('change', async () => {
    const user = window.ProtectCurrentUser;
    const selectedOffice = officeSelect.selectedOptions[0];
    if (!user || savingOffice || !selectedOffice || selectedOffice.disabled) return;

    const sourceOffice = user.user_metadata?.profile_office || null;
    savingOffice = true;
    officeSelect.disabled = true;
    officeStatus.textContent = 'Saving office…';
    try {
        const { error: activityError } = await window.ProtectAuth.client.rpc('record_office_change_attempt', {
            office_name: selectedOffice.textContent.trim(),
            client_platform: 'web'
        });
        if (activityError) console.error('Unable to record the office change attempt.', activityError);
        const { data, error } = await window.ProtectAuth.client.auth.updateUser({
            data: { profile_office: selectedOffice.value }
        });
        if (window.ProtectCurrentUser?.id !== user.id) {
            officeStatus.textContent = '';
            return;
        }
        if (error || !data?.user) throw error || new Error('Account unavailable.');
        window.ProtectCurrentUser = data.user;
        const { error: transferError } = await window.ProtectAuth.client.rpc('record_office_transfer', {
            source_office: sourceOffice,
            target_office: selectedOffice.value,
            client_platform: 'web'
        });
        if (transferError) {
            console.error('Unable to notify the destination office about the transfer.', transferError);
            officeStatus.textContent = 'Office updated, but the destination office alert could not be sent.';
        } else {
            officeStatus.textContent = '';
        }
        void refreshAccountActivity();
        void refreshWorkspaceSummary();
    } catch {
        officeStatus.textContent = 'Could not save the office. Please try again.';
    } finally {
        savingOffice = false;
        renderOfficePreference();
        void refreshAccountActivity();
    }
});

function accountDisplayName(user) {
    const name = user.user_metadata?.full_name || user.user_metadata?.name;
    return typeof name === 'string' ? name.trim() : '';
}

function accountDisplayRole(user, profile) {
    const savedRole = user.user_metadata?.profile_display_role;
    if (displayRoleLabels.has(savedRole)) return savedRole;
    if (profile?.role === 'supervisor') return 'supervising_in_charge';
    return profile?.role === 'officer' ? 'officer' : '';
}

let workspaceSummaryPending = false;
let recentActivityLoaded = false;
const recentActivityState = document.getElementById('recent-activity-state');
const recentActivityList = document.getElementById('recent-activity-list');
const activityTime = new Intl.DateTimeFormat('en-PH', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila'
});

function renderRecentActivity(events) {
    const entries = events.flatMap(event => {
        const label = event.kind === 'record' ? 'Added a record' :
            event.kind === 'document' ? 'Added a document' : '';
        const timestamp = Date.parse(event.created_at);
        if (!label || !Number.isFinite(timestamp)) return [];

        const item = document.createElement('li');
        const action = document.createElement('strong');
        action.textContent = label;
        const time = document.createElement('time');
        time.dateTime = event.created_at;
        time.textContent = activityTime.format(timestamp);
        item.append(action, time);
        return [item];
    });
    recentActivityList.replaceChildren(...entries);
    recentActivityList.hidden = entries.length === 0;
    recentActivityState.hidden = entries.length > 0;
    recentActivityState.textContent = entries.length ? '' : 'No recent activity yet.';
    recentActivityLoaded = true;
}

async function refreshWorkspaceSummary() {
    const userId = window.ProtectCurrentUser?.id;
    if (!window.ProtectAuthReady || !userId || workspaceSummaryPending) return;
    workspaceSummaryPending = true;

    try {
        const { data, error } = await window.ProtectAuth.client.rpc('my_workspace_counts');
        if (window.ProtectCurrentUser?.id !== userId) return;
        if (error || !data) throw error || new Error('Workspace activity is unavailable.');
        document.getElementById('profile-document-count').textContent = data.documents;
        document.getElementById('profile-active-count').textContent = data.active_cases;
        document.getElementById('profile-archived-count').textContent = data.archived_cases;
        if (Array.isArray(data.recent_activity)) renderRecentActivity(data.recent_activity);
        else if (!recentActivityLoaded) recentActivityState.textContent = 'Recent activity is unavailable.';
    } catch {
        if (!recentActivityLoaded) recentActivityState.textContent = 'Recent activity is unavailable.';
    } finally {
        workspaceSummaryPending = false;
    }
}

function renderAccountStatus() {
    const profile = window.ProtectCurrentProfile;
    const user = window.ProtectCurrentUser;
    renderOfficePreference();
    if (!user) return;

    const name = accountDisplayName(user);
    const email = document.getElementById('profile-account-email');
    document.getElementById('profile-account').textContent = name || user.email || 'Signed-in account';
    email.textContent = user.email || '';
    email.hidden = !name || !user.email || name === user.email;
    const role = displayRoleLabels.get(accountDisplayRole(user, profile)) ||
        profileRoleLabels[profile?.role] || profile?.role || 'Role not assigned';
    const profileInactive = profile?.is_active === false;
    document.querySelector('[data-account-role]').textContent = role;
    document.getElementById('account-status-role').textContent = role;

    const accountAccess = document.getElementById('account-access');
    accountAccess.textContent = profileInactive ? 'Profile inactive' : 'Signed in';
    accountAccess.classList.toggle('is-inactive', profileInactive);
    document.getElementById('profile-session-security').textContent = 'Authenticated';
}

accountEditTrigger.addEventListener('click', () => {
    const user = window.ProtectCurrentUser;
    if (accountEditor.open || !user || accountNameInput.disabled) return;
    accountNameInput.value = accountDisplayName(user);
    accountRoleInput.value = accountDisplayRole(user, window.ProtectCurrentProfile);
    accountEditError.textContent = '';
    accountEditStatus.textContent = '';
    accountEditor.showModal();
});

document.getElementById('account-edit-cancel').addEventListener('click', () => accountEditor.close());

accountEditForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!window.ProtectCurrentUser || accountNameInput.disabled) return;
    accountEditError.textContent = '';
    const name = accountNameInput.value.trim();
    const role = accountRoleInput.value;
    if (!name || !displayRoleLabels.has(role)) {
        accountEditError.textContent = 'Enter a display name and select a role.';
        (name ? accountRoleInput : accountNameInput).focus();
        return;
    }

    const controls = [...accountEditForm.elements];
    controls.forEach(control => { control.disabled = true; });
    accountEditStatus.textContent = 'Saving account details…';
    try {
        const { data, error } = await window.ProtectAuth.client.auth.updateUser({
            data: { full_name: name, profile_display_role: role }
        });
        if (error || !data?.user) throw error || new Error('Account unavailable.');
        window.ProtectCurrentUser = data.user;
        renderAccountStatus();
        if (accountEditor.open) accountEditor.close();
        accountEditStatus.textContent = 'Account details saved.';
    } catch {
        const message = 'Could not save account details. Please try again.';
        accountEditStatus.textContent = accountEditor.open ? '' : message;
        accountEditError.textContent = accountEditor.open ? message : '';
    } finally {
        controls.forEach(control => { control.disabled = false; });
    }
});

let profilePictureLoadId = 0;
async function renderProfilePicture() {
    const user = window.ProtectCurrentUser;
    if (!user || !window.ProtectProfilePictures) return;
    const loadId = ++profilePictureLoadId;

    const image = document.querySelector('[data-profile-picture]');
    const placeholder = document.querySelector('[data-profile-picture-placeholder]');
    const button = document.querySelector('[data-profile-picture-button]');
    function showPicture(available) {
        image.hidden = !available;
        placeholder.hidden = available;
        button.setAttribute('aria-label', available ? 'Change profile picture' : 'Add profile picture');
    }

    image.onload = () => showPicture(true);
    image.onerror = () => showPicture(false);
    try {
        let result = await window.ProtectProfilePictures.migrateLocal(user);
        if (window.ProtectCurrentUser?.id !== user.id || loadId !== profilePictureLoadId) return;
        if (result?.user) window.ProtectCurrentUser = result.user;
        const source = result?.url || await window.ProtectProfilePictures.getUrl(user);
        if (window.ProtectCurrentUser?.id !== user.id || loadId !== profilePictureLoadId) return;
        if (source) {
            if (image.getAttribute('src') !== source) image.src = source;
            else showPicture(Boolean(image.naturalWidth));
        } else {
            image.removeAttribute('src');
            showPicture(false);
        }
    } catch (error) {
        console.error('Unable to load the saved profile picture.', error);
        showPicture(false);
        profilePictureError.textContent = 'Could not load the saved picture. Check your connection and try again.';
    }
}

async function resizeProfilePicture(file) {
    const bitmap = await createImageBitmap(file);
    try {
        const canvas = document.createElement('canvas');
        const side = 256;
        canvas.width = canvas.height = side;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Image processing is unavailable.');

        context.fillStyle = '#fff6f2';
        context.fillRect(0, 0, side, side);
        const scale = Math.min(side / bitmap.width, side / bitmap.height);
        const width = bitmap.width * scale;
        const height = bitmap.height * scale;
        context.drawImage(bitmap, (side - width) / 2, (side - height) / 2, width, height);
        return await new Promise((resolve, reject) => {
            canvas.toBlob(blob => {
                if (blob) resolve(blob);
                else reject(new Error('The selected picture could not be processed.'));
            }, 'image/jpeg', 0.85);
        });
    } finally {
        bitmap.close();
    }
}

function updateSidebarPicture(source) {
    const avatar = document.querySelector('.sidebar-avatar');
    if (!avatar) return;

    avatar.replaceChildren();
    const image = document.createElement('img');
    image.src = source;
    image.alt = '';
    image.classList.add('is-loaded');
    avatar.append(image);
}

const profilePictureButton = document.querySelector('[data-profile-picture-button]');
const profilePictureInput = document.getElementById('profile-picture-input');
const profilePictureStatus = document.querySelector('[data-profile-picture-status]');
const profilePictureError = document.querySelector('[data-profile-picture-error]');

profilePictureButton.addEventListener('click', () => profilePictureInput.click());
profilePictureInput.addEventListener('change', async () => {
    const file = profilePictureInput.files[0];
    if (!file) return;

    profilePictureError.textContent = '';
    if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 5 * 1024 * 1024) {
        profilePictureInput.value = '';
        profilePictureError.textContent = 'Choose a JPG or PNG picture up to 5 MB.';
        return;
    }

    profilePictureButton.disabled = true;
    profilePictureStatus.textContent = 'Preparing picture…';
    try {
        const image = await resizeProfilePicture(file);
        const user = window.ProtectCurrentUser;
        if (!user?.id) throw new Error('The signed-in account is unavailable.');
        const savedPicture = await window.ProtectProfilePictures.save(user, image);
        window.ProtectCurrentUser = savedPicture.user;
        if (!savedPicture.url) throw new Error('The uploaded picture could not be opened.');
        profilePictureLoadId += 1;
        profilePictureButton.querySelectorAll('img').forEach(image => { image.hidden = true; });
        document.querySelector('[data-profile-picture-placeholder]').hidden = true;
        const profileImage = document.querySelector('[data-profile-picture]');
        profileImage.src = savedPicture.url;
        profileImage.hidden = false;
        profilePictureButton.setAttribute('aria-label', 'Change profile picture');
        updateSidebarPicture(savedPicture.url);
        profilePictureStatus.textContent = 'Picture saved to your account.';
    } catch (error) {
        console.error('Unable to update the profile picture.', error);
        profilePictureStatus.textContent = 'Click the picture to add or change it.';
        profilePictureError.textContent = 'Could not save this picture. Please try again.';
    } finally {
        profilePictureInput.value = '';
        profilePictureButton.disabled = false;
    }
});

window.addEventListener('protect-auth-ready', () => {
    renderAccountStatus();
    renderProfilePicture();
    void refreshAccountActivity();
    void refreshWorkspaceSummary();
});
window.addEventListener('protect-account-updated', () => {
    renderAccountStatus();
    void renderProfilePicture();
});
if (window.ProtectCurrentUser) {
    renderAccountStatus();
    renderProfilePicture();
    void refreshAccountActivity();
    void refreshWorkspaceSummary();
}
window.addEventListener('focus', refreshWorkspaceSummary);
window.addEventListener('focus', refreshAccountActivity);
window.setInterval(() => {
    if (!document.hidden) {
        void refreshWorkspaceSummary();
        void refreshAccountActivity();
    }
}, 10000);
