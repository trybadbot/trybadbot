import { Context } from '@script/_context';
import strings from '@script/locale';
import style from '@style/sidebar.module.css';
import { useContext, useEffect, useState } from 'react';

export function Category({ children, text }) {
    const { user, loading, guild } = useContext(Context);

    const storageKey = `hide_${guild.id || user?.id}_${text}`;
    const [hideCount, setHideCount] = useState(() => {
        const stored = localStorage.getItem(storageKey);
        return stored !== null ? parseInt(stored) : 0;
    });

    useEffect(() => {
        if (!hideCount && !guild.loading && !loading) {
            localStorage.setItem(storageKey, 1);
            setHideCount(1);
        }
    }, [guild.loading, loading, hideCount, storageKey]);

    const updateHideStatus = () => {
        if (guild.loading || loading) return;
        setHideCount((prev) => {
            const next = prev === 0 ? 1 : 0;
            localStorage.setItem(storageKey, JSON.stringify(next));
            return next;
        });
    };
    return (
        <>
            <div
                onClick={() => {
                    updateHideStatus();
                }}
                className={`${style['sidebar__general-item']} ${
                    hideCount === 1 ? style['category_opened'] : style['category_closed']
                }`}
            >
                <svg width="10" height="6" viewBox="0 0 10 6" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path
                        d="M1 1L5 5L9 1"
                        stroke="#878787"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    />
                </svg>
                <h3>{strings[text]}</h3>
            </div>
            {(hideCount === 1 || loading || guild.loading) && <div>{children}</div>}
        </>
    );
}
