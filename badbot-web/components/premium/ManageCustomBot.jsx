import { useState, useContext, useRef, useEffect } from 'react';
import isEqual from 'lodash/isEqual';
import { Context } from '@script/_context';
import axios from 'axios';
import strings from '../../scripts/locale';
import Select from 'react-select';
import StatusIcon from './StatusIcon';

export default function ManageCustomBot({ s, setSub }) {
    const { guild, user, Toast } = useContext(Context);
    const avatarRef = useRef(null);

    const ACTIVITY_STATUS_LIST = [
        {
            value: 'online',
            label: strings.premium_status_online,
            icon: <StatusIcon color="#42FFA7" height="22" width="22" />,
        },
        {
            value: 'idle',
            label: strings.premium_status_idle,
            icon: <StatusIcon color="#F29F3E" height="22" width="22" />,
        },
        {
            value: 'dnd',
            label: strings.premium_status_dnd,
            icon: <StatusIcon color="#ED4C5C" height="22" width="22" />,
        },
    ];

    const initManageState = {
        name: s.name || '',
        status: {
            name: s.status?.name || '',
            type: s.status?.type || 0,
            url: s.status?.url || '',
            presence: s.status?.presence || ACTIVITY_STATUS_LIST[0].value,
        },
        newAvatar: '',
        token: '',
    };

    const [manage, setManage] = useState(initManageState);
    const [progress, setProgress] = useState(0);

    // Everything below the token field edits the customer's own Discord application, so it needs a
    // linked bot to act on. Until then the token field is the only live control on the card.
    const hasBot = Boolean(s.botid || s.has_token);

    useEffect(() => {
        if (!manage.newAvatar) avatarRef.current.value = '';
    }, [manage]);

    const uploadAvatar = (event) => {
        const file = event.target.files[0];
        const formData = new FormData();
        formData.append('file', file);
        // The subscription this avatar belongs to. This used to be the literal `2`, so every Tier 2
        // avatar was recorded against premium #2 regardless of who uploaded it, and the API cannot
        // authorise an upload it cannot attribute.
        formData.append('id', s.n);
        formData.append('type', 'premium');
        formData.append('module', 'avatar');

        const progress = (percentCompleted) => {
            setProgress(percentCompleted);
        };
        setProgress(1);
        axios
            .post('/upload', formData, {
                headers: {
                    'Content-Type': 'multipart/form-data',
                },
                onUploadProgress: function (progressEvent) {
                    const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
                    progress(percentCompleted);
                },
            })
            .then((response) => {
                setProgress(0);
                setManage({ ...manage, newAvatar: response.data.success });
            })
            .catch((error) => {
                setProgress(0);
                if (error.response && error.response.data && error.response.data.error) {
                    const d = error.response.data;
                    if (strings[`error_upload_${d.error}`]) {
                        return Toast.fire({
                            icon: 'error',
                            title: strings[`error_upload_${d.error}`],
                        });
                    }
                    if (d.message) {
                        return Toast.fire({
                            icon: 'error',
                            title: d.message,
                        });
                    }
                }
                Toast.fire({
                    icon: 'error',
                    title: 'Error, try again later.',
                });

                console.log(error);
            });
    };

    const showRequestError = (code) =>
        Toast.fire({
            icon: 'error',
            title: strings[`error_premium_${code}`] || code || 'Error while sending the request',
        });

    const handleSubmit = () => {
        // The name field is disabled until a bot is linked, so a token-only submit carries an empty
        // name that the rule must not block. Once there is a bot the rule applies in full — an empty
        // name there is a deliberate clear, not an untouched field.
        if (hasBot && (manage.name?.length > 32 || manage.name?.length < 2))
            return Toast.fire({ icon: 'error', title: strings.premium_name_limit });
        if (
            !/^(|[a-zA-Z0-9_]{4,25})$/.test(
                // checks if the input consists of only letters, numbers, underscores, and has a length of 4 to 25 characters, which is a reasonable validation rule for a twitch username
                manage.status.url.replace('https://www.twitch.tv/', ''),
            )
        )
            return Toast.fire({ icon: 'error', title: 'The username you entered is not valid. Please try again.' });

        axios
            .post('/edit_premium', { ...manage, n: s.n, ...(guild.id ? { serverId: guild.id } : {}) })
            .then(({ data }) => {
                // Several refusals in /edit_premium answer 200 with an `error` body, so a resolved
                // promise is not a saved change.
                if (data?.error) return showRequestError(data.error);

                Toast.fire({
                    icon: 'success',
                    title: strings.success,
                });
                // The submitted token is deliberately dropped rather than kept in component state.
                const { token, ...applied } = manage;
                const linked = data?.has_token
                    ? {
                          botid: data.botid,
                          name: data.name,
                          avatar: data.avatar || s.avatar,
                          discriminator: data.discriminator,
                          serverid: data.serverid,
                          token_status: data.token_status,
                          has_token: true,
                      }
                    : {};

                setSub({ ...s, ...applied, ...linked });
                // The form has to follow the fields the API applied: the name box is empty while the
                // card is unlinked, and leaving it that way once a bot exists renders it blank and
                // pins the unsaved-changes bar open against a subscription that already matches.
                setManage((current) => ({ ...current, token: '', ...(linked.name ? { name: linked.name } : {}) }));
            })
            .catch((err) => showRequestError(err.response?.data?.error));
    };

    return (
        <div>
            <div className="row mt-30 border-top pb-3 p-2 pt-0">
                <h6 className="mt-20 text-uppercase section__premium__title">{strings.premium_bot_customization}</h6>
                <div className="col-12 mt-10">
                    <label htmlFor="premium_bot_token" className="control-label">
                        {strings.premium_bot_token}
                    </label>
                    <input
                        id="premium_bot_token"
                        name="premium_bot_token"
                        className="form-control w-100"
                        placeholder={strings.premium_bot_token_placeholder}
                        type="password"
                        autoComplete="off"
                        spellCheck="false"
                        value={manage.token}
                        onChange={(e) => setManage({ ...manage, token: e.target.value.trim() })}
                    />
                    <small className="text-low-gray d-block mt-1">{strings.premium_bot_token_help}</small>
                    {hasBot ? (
                        <small className="text-low-gray d-block mt-1">
                            {strings.premium_bot_token_linked} <code>{s.botid}</code>
                        </small>
                    ) : (
                        <small className="d-block mt-1" style={{ color: '#F29F3E' }}>
                            <i className="fa-solid fa-triangle-exclamation"></i> {strings.premium_bot_token_warning}
                        </small>
                    )}
                    {s.token_status && s.token_status !== 'active' && (
                        <small className="d-block mt-1" style={{ color: '#ED4C5C' }}>
                            {strings[`premium_status_${s.token_status}`]}
                        </small>
                    )}
                </div>
                <div className="col mt-10 d-flex gap-3 flex-1" style={{ minWidth: '300px' }}>
                    <div className="full-width">
                        <div className="d-flex flex-1 gap-2">
                            <div className="update-subscription-avatar">
                                <label htmlFor="update-avatar">
                                    {!!progress && (
                                        <svg className="progress-ring" width="50" height="50">
                                            <circle
                                                className="progress-ring__circle"
                                                stroke="#2cb274"
                                                strokeWidth="4"
                                                fill="transparent"
                                                r="23"
                                                cx="25"
                                                cy="25"
                                                strokeDasharray={`${progress} ${progress * 2 * Math.PI}`}
                                            />
                                        </svg>
                                    )}
                                    <div className="status__icon">
                                        {manage.status.presence === 'online' && (
                                            <StatusIcon color="#42FFA7" height="32" width="32" />
                                        )}
                                        {manage.status.presence === 'dnd' && (
                                            <StatusIcon color="#ED4C5C" height="32" width="32" />
                                        )}
                                        {manage.status.presence === 'idle' && (
                                            <StatusIcon color="#F29F3E" height="32" width="32" />
                                        )}
                                    </div>
                                    <img
                                        className="subscription-avatar"
                                        src={
                                            manage.newAvatar ||
                                            s.avatar ||
                                            'https://cdn.discordapp.com/embed/avatars/0.png'
                                        }
                                        alt="subscription-avatar"
                                    />
                                    <span>{strings.premium_change_avatar}</span>
                                    <i class="far fa-image"></i>
                                </label>
                                <input
                                    hidden
                                    type="file"
                                    name="update-avatar"
                                    id="update-avatar"
                                    disabled={!hasBot}
                                    onChange={uploadAvatar}
                                    accept="image/*"
                                    ref={avatarRef}
                                />
                            </div>
                            <div className="w-100">
                                <label htmlFor="premium_bot_username" className="control-label">
                                    {strings.premium_bot_username}
                                </label>
                                <input
                                    id="premium_bot_username"
                                    disabled={!hasBot}
                                    name="premium_bot_username"
                                    className="form-control w-100"
                                    placeholder={strings.premium_bot_username}
                                    type="text"
                                    value={manage.name}
                                    onChange={(e) => setManage({ ...manage, name: e.target.value })}
                                    autoComplete="off"
                                />
                                <label className="control-label mt-15">{strings.premium_bot_status}</label>
                                <Select
                                    classNamePrefix="formselect"
                                    options={ACTIVITY_STATUS_LIST}
                                    onChange={(e) =>
                                        setManage({
                                            ...manage,
                                            status: {
                                                ...manage.status,
                                                presence: e.value,
                                            },
                                        })
                                    }
                                    value={ACTIVITY_STATUS_LIST.find((e) => e.value === manage.status?.presence)}
                                    isSearchable={false}
                                    isDisabled={!hasBot}
                                    placeholder={strings.select_placeholder_select}
                                    noOptionsMessage={() => strings.no_option}
                                    getOptionLabel={(e) => (
                                        <div className="d-flex align-items-center">
                                            <div className="d-flex align-items-center justify-content-center">
                                                {e.icon}
                                            </div>
                                            <span className="select__label">{e.label}</span>
                                        </div>
                                    )}
                                />
                            </div>
                        </div>
                    </div>
                </div>
                <div className="col mt-10 flex-1" style={{ minWidth: '300px' }}>
                    <label htmlFor="premium_bot_status" className="control-label">
                        {strings.premium_bot_activity}
                    </label>
                    <div>
                        <select
                            value={Number(manage.status.type)}
                            id="premium_bot_status_type"
                            disabled={!hasBot}
                            className="form-control form-select"
                            onChange={(e) =>
                                setManage({
                                    ...manage,
                                    status: {
                                        ...manage.status,
                                        type: Number(e.target.value),
                                    },
                                })
                            }
                        >
                            <option value={0}>Playing</option>
                            <option value={1}>Streaming </option>
                            <option value={2}>Listening</option>
                            <option value={3}>Watching</option>
                        </select>
                        <textarea
                            id="premium_bot_status"
                            disabled={!hasBot}
                            name="premium_bot_status"
                            className="form-control"
                            placeholder={strings.premium_bot_status}
                            type="text"
                            value={manage.status.name}
                            onChange={(e) => {
                                setManage({
                                    ...manage,
                                    status: {
                                        ...manage.status,
                                        name: e.target.value,
                                    },
                                });
                            }}
                            autoComplete="off"
                        />
                    </div>
                    {manage.status.type === 1 && (
                        <input
                            id="premium_bot_stream_url"
                            disabled={!hasBot}
                            name="premium_bot_stream_url"
                            className="form-control mt-10"
                            placeholder={strings.Username}
                            pattern="https://.*"
                            type="url"
                            autoComplete="off"
                            value={manage.status?.url?.replace('https://www.twitch.tv/', '')}
                            onChange={(e) => {
                                setManage({
                                    ...manage,
                                    status: {
                                        ...manage.status,
                                        url: `https://www.twitch.tv/${e.target.value.trim()}`,
                                    },
                                });
                            }}
                        />
                    )}
                </div>
            </div>
            {!isEqual(manage, initManageState) && (
                <div className="d-flex gap-1 justify-content-end pt-20">
                    <button className="btn btn-primary btn-icon active" onClick={handleSubmit}>
                        {strings.save}
                    </button>
                    <button className="btn btn-primary btn-icon" onClick={() => setManage(initManageState)}>
                        {strings.cancel}
                    </button>
                </div>
            )}
        </div>
    );
}
