(function () {
    'use strict';
    const config = window.PROTECT_SUPABASE || {};
    let error = '';
    let client = null;
    if (!['http:', 'https:'].includes(location.protocol)) {
        error = 'Open this website using Live Server or a local HTTP server, not by double-clicking the HTML file.';
    } else if (!config.url || config.url.includes('PASTE_') || !config.publishableKey || config.publishableKey.includes('PASTE_')) {
        error = 'Supabase setup is incomplete. Add your Project URL and publishable key in auth/config.js.';
    } else if (!config.publishableKey.startsWith('sb_publishable_')) {
        error = 'Use a Supabase publishable key beginning with sb_publishable_. Never use a secret or service_role key.';
    } else if (!window.supabase) {
        error = 'The Supabase library could not load. Check your internet connection and reload.';
    } else {
        try {
            const url = new URL(config.url);
            if (url.protocol !== 'https:') throw new Error('Project URL must start with https://');
            client = window.supabase.createClient(config.url, config.publishableKey, {
                auth: {
                    persistSession: true,
                    autoRefreshToken: true,
                    detectSessionInUrl: true,
                    storage: window.sessionStorage
                }
            });
        } catch (failure) {
            error = 'Check the Project URL and publishable key in auth/config.js.';
        }
    }
    window.ProtectAuth = { client, error };

    const profilePictureBucket = 'profile-pictures';
    const profilePicturePath = userId => `${userId}/profile.jpg`;
    const localPictureKey = userId => `protect-profile-picture:${userId}`;
    const validLocalPicture = value => typeof value === 'string'
        && value.length <= 180000
        && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(value);

    async function getProfilePictureUrl(user) {
        const path = user?.user_metadata?.profile_picture_path;
        if (!client || !user?.id || path !== profilePicturePath(user.id)) return null;

        const { data, error: pictureError } = await client.storage
            .from(profilePictureBucket)
            .createSignedUrl(path, 60 * 60 * 24 * 7);
        if (pictureError) throw pictureError;
        return data.signedUrl;
    }

    async function saveProfilePicture(user, image) {
        if (!client || !user?.id || !(image instanceof Blob)) {
            throw new Error('The signed-in account or profile picture is unavailable.');
        }

        const path = profilePicturePath(user.id);
        const { error: uploadError } = await client.storage
            .from(profilePictureBucket)
            .upload(path, image, {
                cacheControl: '3600',
                contentType: 'image/jpeg',
                upsert: true
            });
        if (uploadError) throw uploadError;

        const { data, error: updateError } = await client.auth.updateUser({
            data: { profile_picture_path: path }
        });
        if (updateError || !data?.user) throw updateError || new Error('The profile picture could not be linked to this account.');

        try {
            localStorage.removeItem(localPictureKey(user.id));
        } catch (storageError) {
            console.error('Unable to remove the old browser-only profile picture.', storageError);
        }

        return { user: data.user, url: await getProfilePictureUrl(data.user) };
    }

    async function migrateLocalProfilePicture(user) {
        const existingUrl = await getProfilePictureUrl(user);
        if (existingUrl) return { user, url: existingUrl };
        if (!user?.id || user.user_metadata?.profile_picture_path) return null;

        let savedPicture;
        try {
            savedPicture = localStorage.getItem(localPictureKey(user.id));
        } catch (storageError) {
            console.error('Unable to read the browser-only profile picture.', storageError);
            return null;
        }
        if (!validLocalPicture(savedPicture)) return null;

        const response = await fetch(savedPicture);
        if (!response.ok) throw new Error('The browser-only profile picture could not be read.');
        return saveProfilePicture(user, await response.blob());
    }

    window.ProtectProfilePictures = {
        getUrl: getProfilePictureUrl,
        migrateLocal: migrateLocalProfilePicture,
        save: saveProfilePicture
    };
})();
