/* eslint-disable indent */
import { useContext, useMemo, useState } from 'react';
import Select from 'react-select';
import Command from '@component/Command';
import commands from '@script/commands';
import strings from '@script/locale';
import makeAnimated from 'react-select/animated';
import { FilledSelectInput } from '@component/fields';
import { Context } from '@script/_context';
import PagesTitle from '@component/PagesTitle';
import Unsaved from '@component/unsaved';
import { ROLES_STYLES } from '@script/constants';
import InfoIconWithText from '@component/InfoIconWithText';

export default function Music() {
    const { guild } = useContext(Context);
    const [state, setStates] = useState(guild?.music || {});
    const setState = (object) => setStates((prevState) => ({ ...prevState, ...object }));

    const musicCommands = useMemo(
        () =>
            commands.music.map((command, index) => (
                <Command key={index} name={command} premium={['24/7', 'vol'].includes(command)} />
            )),
        [],
    );
    return (
        <>
            <PagesTitle
                data={{
                    name: 'Music',
                    description: 'music_description',
                    module: 'music',
                }}
            />
            <Unsaved method="music" state={state} setStates={setStates} default={{ roles: [] }} />
            <label className="control-label" htmlFor="music_dj_roles">
                {strings.music_dj_roles}
                <InfoIconWithText text={strings.music_dj_roles_info} />
            </label>
            <Select
                onChange={(values) => setState({ roles: values.map(({ value }) => value) })}
                value={guild?.roles
                    ?.filter((role) => [...(Array.isArray(state?.roles) ? state?.roles : [])].includes(role.id))
                    .map((role) => ({
                        label: role.name,
                        value: role.id,
                        color: role.color,
                    }))}
                classNamePrefix="formselect"
                inputProps={{ id: 'music_dj_roles' }}
                components={makeAnimated()}
                options={guild?.roles
                    ?.filter((role) => role.id !== guild?.id)
                    .map((role) => ({
                        label: role.name,
                        value: role.id,
                        color: role.color,
                    }))}
                isMulti
                placeholder={strings.select_placeholder_select}
                styles={ROLES_STYLES}
                noOptionsMessage={() => strings.no_option}
            />
            {musicCommands}
        </>
    );
}
