(function () {
    'use strict';
    const scriptUrl = document.currentScript.src;
    const signInUrl = new URL('../signin/sign-in.html', scriptUrl).href;
    const profileUrl = new URL('../profile/profile.html', scriptUrl).href;
    const auth = window.ProtectAuth;
    let accountControlsReady = false;
    let signingOut = false;
    let officialPresence;
    let presenceStarting = false;
    let adminTabLockHeld = false;
    let releaseAdminTabLock;
    let signOutRedirectReason = '';
    let activeOfficialsCountLoading = false;
    const activeOfficialsCount = document.getElementById('active-officials-count');
    const onlineOfficialsCount = document.getElementById('officials-online-count');

    async function loadActiveOfficials() {
        if (!activeOfficialsCount || !window.ProtectCurrentUser || activeOfficialsCountLoading || signingOut) return;
        activeOfficialsCountLoading = true;
        try {
            const { data, error } = await auth.client.rpc('desktop_official_count');
            if (error) throw error;
            activeOfficialsCount.textContent = Number.isInteger(data) ? data : '\u2014';
        } catch (error) {
            console.error('Could not load the active official account count.', error);
        } finally {
            activeOfficialsCountLoading = false;
        }
    }

    function normalizeOffice(office) {
        return typeof office === 'string' ? office.trim().toLowerCase() : '';
    }

    function onlineOfficialsInCurrentOffice(channel) {
        const office = normalizeOffice(window.ProtectCurrentUser?.user_metadata?.profile_office);
        if (!office) return 0;
        return Object.values(channel.presenceState()).filter(presences =>
            Array.isArray(presences)
            && presences.some(presence => normalizeOffice(presence.office) === office)
        ).length;
    }

    async function trackOfficialPresence(channel) {
        const user = window.ProtectCurrentUser;
        if (!user || officialPresence !== channel) return;
        try {
            const result = await channel.track({
                online: true,
                office: normalizeOffice(user.user_metadata?.profile_office)
            });
            if (officialPresence !== channel) return;
            if (result !== 'ok') {
                showOnlineOfficials();
                console.error('Could not track official presence.', result);
                return;
            }
            showOnlineOfficials(onlineOfficialsInCurrentOffice(channel));
        } catch (error) {
            if (officialPresence === channel) showOnlineOfficials();
            console.error('Could not track official presence.', error);
        }
    }

    function showOnlineOfficials(count) {
        if (onlineOfficialsCount) onlineOfficialsCount.textContent = count ?? '\u2014';
    }

    async function startOfficialPresence(user) {
        if (officialPresence || presenceStarting) return;
        presenceStarting = true;
        showOnlineOfficials();

        try {
            // Send the signed-in user's token with the first private channel join.
            await auth.client.realtime.setAuth();
            if (!presenceStarting || signingOut) return;
            const channel = auth.client.channel('protect-official-presence', {
                config: { private: true, presence: { enabled: true, key: user.id } }
            });
            officialPresence = channel;
            channel.on('presence', { event: 'sync' }, () => {
                if (officialPresence !== channel) return;
                showOnlineOfficials(onlineOfficialsInCurrentOffice(channel));
            }).subscribe(async (status, error) => {
                if (officialPresence !== channel) return;
                if (status === 'SUBSCRIBED') {
                    await trackOfficialPresence(channel);
                } else {
                    showOnlineOfficials();
                    if (error) console.error('Official presence connection failed.', error);
                }
            });
        } catch (error) {
            console.error('Could not start official presence.', error);
        } finally {
            presenceStarting = false;
        }
    }

    function stopOfficialPresence() {
        presenceStarting = false;
        if (!officialPresence) return;
        const channel = officialPresence;
        officialPresence = undefined;
        showOnlineOfficials();
        void auth.client.removeChannel(channel).catch(() => {});
    }

    function redirect(reason) {
        window.ProtectSidebarIdentity?.clear();
        const destination = new URL(signInUrl);
        if (reason) destination.searchParams.set('auth_error', reason);
        location.replace(destination.href);
    }

    async function acquireAdminTabLock(user) {
        if (window.ProtectCurrentProfile?.role !== 'administrator') return true;
        if (adminTabLockHeld) return true;
        if (!navigator.locks?.request) {
            signOutRedirectReason = 'single-tab-unavailable';
            try {
                await auth.client.auth.signOut({ scope: 'local' });
            } catch (error) {
                console.error('Could not clear the administrator session without tab locking.', error);
            }
            redirect('single-tab-unavailable');
            return false;
        }

        let resolveAcquired;
        const acquiredResult = new Promise(resolve => { resolveAcquired = resolve; });
        void navigator.locks.request(`protect-admin-single-tab:${user.id}`, {
            mode: 'exclusive', ifAvailable: true
        }, lock => {
            if (!lock) {
                resolveAcquired(false);
                return;
            }
            adminTabLockHeld = true;
            resolveAcquired(true);
            return new Promise(resolve => { releaseAdminTabLock = resolve; });
        }).catch(error => {
            console.error('Could not acquire the administrator tab lock.', error);
            resolveAcquired(false);
        });

        if (await acquiredResult) return true;
        signOutRedirectReason = 'another-tab';
        try {
            await auth.client.auth.signOut({ scope: 'local' });
        } catch (error) {
            console.error('Could not clear the extra administrator tab session.', error);
        }
        redirect('another-tab');
        return false;
    }

    function releaseAdminTab() {
        if (!releaseAdminTabLock) return;
        const release = releaseAdminTabLock;
        releaseAdminTabLock = undefined;
        adminTabLockHeld = false;
        release();
    }
    function bindSignOut(button, status) {
        const label = button.textContent;
        button.addEventListener('click', async () => {
            if (signingOut) return;
            signingOut = true;
            status.textContent = '';
            button.disabled = true;
            button.textContent = 'Logging out...';
            try {
                const { error } = await auth.client.auth.signOut({ scope: 'local' });
                if (error) throw error;
                try {
                    sessionStorage.removeItem('protect-demo-records-v1');
                    sessionStorage.removeItem('protect-records-v2');
                    sessionStorage.removeItem('protect-walk-ins-v1');
                } catch (error) { /* Browser storage is optional. */ }
                redirect();
            } catch (error) {
                status.textContent = 'Sign-out failed. Check your connection and try again.';
                signingOut = false;
                button.disabled = false;
                button.textContent = label;
            }
        });
    }

    function profileImageUrl(user) {
        if (user.id) {
            try {
                const savedPicture = localStorage.getItem(`protect-profile-picture:${user.id}`);
                if (savedPicture?.length <= 180000 &&
                    /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(savedPicture)) return savedPicture;
            } catch (error) {
                console.error('Unable to read the saved profile picture.', error);
            }
        }

        const metadata = user.user_metadata || {};
        const candidate = metadata.avatar_url || metadata.picture || metadata.photo_url;
        if (typeof candidate !== 'string' || !candidate.trim()) return null;
        if (candidate.length <= 180000 &&
            /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(candidate)) return candidate;
        try {
            const url = new URL(candidate, location.origin);
            return url.protocol === 'https:' || url.origin === location.origin ? url.href : null;
        } catch {
            return null;
        }
    }

    function profileInitials(user, email) {
        const name = user.user_metadata?.full_name || user.user_metadata?.name;
        if (typeof name !== 'string' || !name.trim()) return email.slice(0, 2).toUpperCase();
        const words = name.trim().split(/\s+/);
        return (words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0].slice(0, 2)).toUpperCase();
    }

    function renderSignedInIdentity(user) {
        const email = user.email || 'Signed-in account';
        const name = user.user_metadata?.full_name || user.user_metadata?.name;
        const displayName = typeof name === 'string' && name.trim() ? name.trim() : email;
        const roleLabels = new Map([
            ['officer', 'Officer'],
            ['supervising_in_charge', 'Supervising in-charge']
        ]);
        const displayRole = roleLabels.get(user.user_metadata?.profile_display_role);

        document.querySelectorAll('.officer-name').forEach(element => {
            element.textContent = displayName;
        });
        document.querySelectorAll('[data-account-email]').forEach(element => {
            element.textContent = email;
        });
        if (displayRole) {
            document.querySelectorAll('.officer-role').forEach(element => {
                element.textContent = displayRole;
            });
        }
        if (window.ProtectSidebarIdentity) {
            const identity = {
                id: user.id,
                name: displayName,
                role: displayRole,
                initials: profileInitials(user, user.email || ''),
                photo: profileImageUrl(user)
            };
            window.ProtectSidebarIdentity.remember(identity);
            if (user.user_metadata?.profile_picture_path && window.ProtectProfilePictures) {
                void window.ProtectProfilePictures.getUrl(user).then(photo => {
                    if (photo && window.ProtectCurrentUser?.id === user.id) {
                        window.ProtectSidebarIdentity.remember({ ...identity, photo });
                    }
                }).catch(error => {
                    console.error('Unable to load the account profile picture.', error);
                });
            }
        }
    }

    function setupSidebarHover() {
        const sidebar = document.querySelector('.sidebar');
        const usesIconRail = [...document.querySelectorAll('link[rel="stylesheet"]')]
            .some(link => link.href.includes('system-sidebar.css'));
        if (!sidebar || !usesIconRail) return;

        sidebar.querySelectorAll('.nav-link[title]').forEach(link => {
            link.removeAttribute('title');
        });

        const desktop = window.matchMedia('(min-width: 651px)');
        const expandedStateKey = 'protect-desktop-sidebar-expanded';
        const root = document.documentElement;
        try {
            sessionStorage.removeItem(expandedStateKey);
        } catch (error) {
            console.warn('Could not restore the sidebar state after navigation.', error);
        }

        const scrim = document.createElement('div');
        scrim.className = 'sidebar-scrim';
        scrim.setAttribute('aria-hidden', 'true');
        document.body.append(scrim);

        let hoverTimer;
        let collapseTimer;
        let restoredFromNavigation = root.classList.contains('sidebar-hover-restored') && desktop.matches;
        let pointerInside = restoredFromNavigation;
        let savedNavigationState = false;
        const finishCollapse = () => {
            sidebar.classList.remove('is-expanded', 'is-collapsing');
        };
        const collapse = immediate => {
            window.clearTimeout(hoverTimer);
            document.body.classList.remove('sidebar-expanded');
            if (!sidebar.classList.contains('is-expanded')) {
                window.clearTimeout(collapseTimer);
                sidebar.classList.remove('is-collapsing');
                return;
            }
            if (immediate || !desktop.matches) {
                window.clearTimeout(collapseTimer);
                finishCollapse();
                return;
            }
            if (sidebar.classList.contains('is-collapsing')) return;
            sidebar.classList.add('is-collapsing');
            collapseTimer = window.setTimeout(finishCollapse, 300);
        };
        const expand = () => {
            window.clearTimeout(collapseTimer);
            sidebar.classList.remove('is-collapsing');
            sidebar.classList.add('is-expanded');
            document.body.classList.add('sidebar-expanded');
        };

        if (pointerInside) {
            expand();
        }
        root.classList.remove('sidebar-hover-restored');

        sidebar.addEventListener('pointerenter', event => {
            if (!desktop.matches || event.pointerType === 'touch') return;
            pointerInside = true;
            window.clearTimeout(hoverTimer);
            hoverTimer = window.setTimeout(() => {
                if (!pointerInside || !desktop.matches) return;
                expand();
            }, 300);
        });

        sidebar.addEventListener('pointerleave', () => {
            restoredFromNavigation = false;
            pointerInside = false;
            if (savedNavigationState) {
                savedNavigationState = false;
                try {
                    sessionStorage.removeItem(expandedStateKey);
                } catch {
                    // Session storage can be unavailable.
                }
            }
            collapse();
        });

        sidebar.addEventListener('click', event => {
            const link = event.target.closest('a[href]');
            if (!link || event.defaultPrevented || event.button !== 0 ||
                event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
                (link.target && link.target !== '_self') || !pointerInside ||
                !sidebar.classList.contains('is-expanded') || link.origin !== location.origin) return;
            try {
                sessionStorage.setItem(expandedStateKey, JSON.stringify({ url: link.href, time: Date.now() }));
                savedNavigationState = true;
            } catch (error) {
                console.warn('Could not preserve the sidebar state during navigation.', error);
            }
        });

        document.addEventListener('pointermove', event => {
            if (!restoredFromNavigation || event.pointerType === 'touch') return;
            restoredFromNavigation = false;
            if (event.composedPath().includes(sidebar)) return;
            pointerInside = false;
            collapse();
        });

        window.addEventListener('protect-auth-ready', () => {
            window.requestAnimationFrame(() => {
                if (!desktop.matches || !sidebar.matches(':hover')) return;
                pointerInside = true;
                window.clearTimeout(hoverTimer);
                expand();
            });
        }, { once: true });

        desktop.addEventListener('change', event => {
            if (!event.matches) {
                restoredFromNavigation = false;
                pointerInside = false;
                collapse(true);
            }
        });
    }

    function setupAccountControls() {
        if (accountControlsReady) return;
        accountControlsReady = true;
        const profileSignOut = document.querySelector('[data-profile-sign-out]');
        const footer = document.querySelector('.sidebar-footer');
        const account = footer?.querySelector('.officer');
        if (account) {
            const link = document.createElement('a');
            link.className = account.className;
            link.href = profileUrl;
            link.setAttribute('aria-label', 'My profile');
            if (profileSignOut) link.setAttribute('aria-current', 'page');
            link.append(...account.childNodes);
            account.replaceWith(link);
        }

        const navigation = document.querySelector('.navigation');
        if (navigation) {
            const link = document.createElement('a');
            const mobile = window.matchMedia('(max-width: 650px)');
            link.className = 'nav-link';
            link.href = profileUrl;
            link.textContent = 'My profile';
            if (profileSignOut) link.setAttribute('aria-current', 'page');
            const update = () => { link.style.display = mobile.matches ? '' : 'none'; };
            update();
            mobile.addEventListener('change', update);
            navigation.append(link);
        }

        if (profileSignOut) {
            bindSignOut(profileSignOut, document.querySelector('[data-sign-out-error]'));
        } else if (footer) {
            const status = document.createElement('p');
            status.setAttribute('role', 'alert');
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = 'Sign out';
            button.className = 'nav-link';
            bindSignOut(button, status);
            footer.append(button, status);
        }
    }

    setupSidebarHover();

    async function check() {
        if (!auth || auth.error || !auth.client) { redirect('configuration'); return; }
        try {
            const { data, error } = await auth.client.auth.getUser();
            if (error || !data.user) { redirect('session'); return; }
            const { data: profile, error: profileError } = await auth.client
                .from('official_profiles').select('role,is_active').eq('id', data.user.id).maybeSingle();
            if (profileError) { redirect('connection'); return; }
            window.ProtectCurrentProfile = profile;
            if (!await acquireAdminTabLock(data.user)) return;
            if (profile?.role === 'mobile_walk_ins') {
                window.ProtectSidebarIdentity?.clear();
                redirect('mobile-disabled');
                return;
            }
            window.ProtectCurrentUser = data.user;
            if (profile?.is_active && profile.role !== 'mobile_walk_ins') {
                void loadActiveOfficials();
                void startOfficialPresence(data.user);
            }
            renderSignedInIdentity(data.user);
            setupAccountControls();
            if (window.ProtectStore) {
                try {
                    await window.ProtectStore.refresh();
                } catch {
                    const warning = document.createElement('p');
                    warning.setAttribute('role', 'alert');
                    warning.textContent = 'Could not load shared records. Check your connection and refresh.';
                    (document.querySelector('main') || document.body).prepend(warning);
                }
            }
            window.ProtectAuthReady = true;
            window.dispatchEvent(new Event('protect-auth-ready'));
            document.documentElement.classList.remove('auth-pending');
        } catch (error) { redirect('connection'); }
    }
    if (auth && auth.client) {
        auth.client.auth.onAuthStateChange((event, session) => {
            if (event === 'SIGNED_OUT') {
                stopOfficialPresence();
                releaseAdminTab();
                const reason = signOutRedirectReason;
                signOutRedirectReason = '';
                redirect(reason);
            }
            const user = session?.user;
            if (event === 'USER_UPDATED' && user && user.id === window.ProtectCurrentUser?.id) {
                window.ProtectCurrentUser = user;
                renderSignedInIdentity(user);
                window.dispatchEvent(new Event('protect-account-updated'));
                window.setTimeout(() => {
                    if (window.ProtectCurrentUser?.id !== user.id) return;
                    void loadActiveOfficials();
                    if (officialPresence) void trackOfficialPresence(officialPresence);
                }, 0);
            }
        });
    }
    window.addEventListener('pagehide', () => {
        stopOfficialPresence();
        releaseAdminTab();
    });
    window.addEventListener('focus', () => { void loadActiveOfficials(); });
    window.setInterval(() => {
        if (!document.hidden) void loadActiveOfficials();
    }, 30000);
    window.addEventListener('pageshow', event => { if (event.persisted) { document.documentElement.classList.add('auth-pending'); check(); } });
    const sharedList = /\/(?:overview|record|analytics|document)\/[^/]+\.html$/.test(location.pathname);
    if (sharedList && window.ProtectStore) {
        async function syncSharedRecords() {
            if (!window.ProtectAuthReady || document.hidden || signingOut) return;
            try {
                await window.ProtectStore.refresh();
                window.dispatchEvent(new Event('protect-cases-updated'));
            } catch { /* Keep the last successful list while reconnecting. */ }
        }
        window.addEventListener('focus', syncSharedRecords);
        window.setInterval(syncSharedRecords, 10000);
    }
    check();
})();
