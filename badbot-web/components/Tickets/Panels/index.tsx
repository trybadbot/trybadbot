import { useState, useContext, useEffect, useCallback } from 'react';
import { Ticket, Copy, Trash } from 'iconsax-react';
import Dropdown from '@component/dropdown';
import PanelForm from './PanelForm';
import { Context } from '@script/_context';
import axios from 'axios';
import Confirm from '@component/Confirm';
import Loading from '@component/loader';
import strings from '@script/locale';

const LoadingIcon = (
    <svg
        className="tw--ml-1 tw--mr-2 tw-h-4 tw-w-4 tw-animate-spin tw-text-white"
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
    >
        <circle className="tw-opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
        <path className="tw-opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
);

function Panels() {
    const { guild, Toast } = useContext(Context);

    const [loading, setLoading] = useState({
        creating: false,
        duplicating: false,
        deleting: false,
    });
    const [showForm, setShowForm] = useState(false);
    const [editingPanel, setEditingPanel] = useState<any>(null);
    const [panels, setPanels] = useState([]);
    const [pagination, setPagination] = useState({
        page: 1,
        limit: 25,
        total: 0,
        pages: 0,
    });
    const [loadingPanels, setLoadingPanels] = useState(true);
    const [confirmDelete, setConfirmDelete] = useState({
        show: false,
        panel: null,
        loading: false,
    });

    const fetchPanels = useCallback(
        async (page = 1) => {
            if (!guild?.id) return;

            try {
                setLoadingPanels(true);
                const { data } = await axios.get(
                    `/guilds/${guild.id}/ticket-panels?page=${page}&limit=${pagination.limit}`,
                );
                setPanels(data.panels);
                setPagination(data.pagination);
            } catch (error) {
                console.error('Failed to fetch panels:', error);
                Toast.fire({
                    icon: 'error',
                    title: 'Failed to load panels',
                });
            } finally {
                setLoadingPanels(false);
            }
        },
        [guild?.id, pagination.limit, Toast],
    );

    useEffect(() => {
        if (guild?.id) {
            fetchPanels();
        }
    }, [guild?.id, fetchPanels]);

    const createNewPanel = async () => {
        try {
            setLoading({ ...loading, creating: true });
            const { data } = await axios.post(`/guilds/${guild.id}/ticket-panels`, {
                name: 'New Panel',
                enabled: true,
                button_label: 'Create Ticket',
                naming_scheme: 'ticket-{number}',
                user_limit: 1,
                cooldown: 0,
            });

            setPanels([...panels, data.panel]);
            setEditingPanel(data.panel);
            setShowForm(true);

            Toast.fire({
                icon: 'success',
                title: 'Panel created successfully',
            });
        } catch (error) {
            console.error('Failed to create panel:', error);
            Toast.fire({
                icon: 'error',
                title: 'Failed to create panel',
            });
        } finally {
            setLoading({ ...loading, creating: false });
        }
    };

    const editPanel = (panel: any) => {
        setEditingPanel(panel);
        setShowForm(true);
    };

    const duplicatePanel = async (panel: any) => {
        try {
            setLoading({ ...loading, duplicating: panel.id });
            const { data } = await axios.post(`/guilds/${guild.id}/ticket-panels/${panel.id}/clone`, {
                name: `${panel.name} (Copy)`,
            });
            setPanels([...panels, data.panel]);
            Toast.fire({
                icon: 'success',
                title: 'Panel duplicated successfully',
            });
        } catch (error) {
            console.error('Failed to duplicate panel:', error);
            Toast.fire({
                icon: 'error',
                title: 'Failed to duplicate panel',
            });
        } finally {
            setLoading({ ...loading, duplicating: false });
        }
    };

    const handleDeleteConfirm = async () => {
        try {
            setConfirmDelete({ ...confirmDelete, loading: true });
            await axios.delete(`/guilds/${guild.id}/ticket-panels/${confirmDelete.panel.id}`);
            setPanels(panels.filter((p) => p.id !== confirmDelete.panel.id));
            Toast.fire({
                icon: 'success',
                title: 'Panel deleted successfully',
            });
            setConfirmDelete({ show: false, panel: null, loading: false });
        } catch (error) {
            console.error('Failed to delete panel:', error);
            Toast.fire({
                icon: 'error',
                title: 'Failed to delete panel',
            });
            setConfirmDelete({ ...confirmDelete, loading: false });
        }
    };

    if (showForm) {
        return (
            <PanelForm
                isNew={!editingPanel?.id}
                panelData={editingPanel}
                onCancel={() => {
                    setShowForm(false);
                    setEditingPanel(null);
                    fetchPanels();
                }}
                panels={panels}
            />
        );
    }

    if (loadingPanels) {
        return <Loading type={'sm'} />;
    }

    return (
        <div>
            <div className="tw-mb-6 tw-flex tw-flex-row tw-items-center tw-justify-between tw-gap-3 md:tw-flex-row md:tw-items-center sm:tw-flex-col sm:tw-items-start">
                <h2 className="tw-m-0 tw-font-normal">{strings.ticket_panels || 'Ticket Panels'}</h2>
                <button
                    onClick={createNewPanel}
                    className="tw-btn-primary tw-btn-icon tw-min-w-[66px] tw-max-w-[220px]"
                    disabled={loading.creating}
                >
                    <span>{strings.tickets_create_panel || 'Create Panel'}</span>
                    {loading.creating && LoadingIcon}
                </button>
            </div>

            <Confirm
                title="are_you_sure"
                text={`${strings.tickets_delete_confirm || 'Are you sure you want to delete'} "${
                    confirmDelete.panel?.name
                }"? ${strings.tickets_action_cannot_undone || 'This action cannot be undone.'}`}
                show={confirmDelete.show}
                onConfirm={handleDeleteConfirm}
                onCancel={() => setConfirmDelete({ show: false, panel: null, loading: false })}
                loading={confirmDelete.loading}
            />

            <div className="tw-flex tw-flex-col tw-gap-3">
                {panels.length === 0 ? (
                    <div className="tw-rounded-xl tw-bg-grey-4 tw-p-8 tw-text-center">
                        <Ticket size="48" className="tw-mx-auto tw-mb-4 tw-text-grey-text2" />
                        <p className="tw-mb-2 tw-text-grey-text2">
                            {strings.tickets_no_panels || 'No ticket panels created yet'}
                        </p>
                        <p className="tw-text-sm tw-text-grey-text3">
                            {strings.tickets_first_panel || 'Create your first panel to start managing tickets'}
                        </p>
                    </div>
                ) : (
                    panels.map((panel) => {
                        const channelName = panel.channel_id
                            ? guild?.channels?.find((ch) => ch.id === panel.channel_id)?.name || 'unknown-channel'
                            : 'no-channel';

                        return (
                            <div
                                key={panel.id}
                                className="tw-flex tw-flex-row tw-items-center tw-justify-between tw-gap-3 tw-rounded-xl tw-bg-grey-4 tw-p-4 tw-transition-colors tw-duration-200 hover:tw-bg-grey-4/70 md:tw-flex-row md:tw-items-center sm:tw-flex-col sm:tw-items-start"
                            >
                                <div
                                    className="tw-group tw-flex tw-w-auto tw-flex-1 tw-cursor-pointer tw-flex-row tw-items-center tw-gap-4 md:tw-w-auto md:tw-flex-row md:tw-items-center md:tw-gap-4 sm:tw-w-full sm:tw-flex-col sm:tw-items-start sm:tw-gap-3"
                                    onClick={() => editPanel(panel)}
                                >
                                    <div className="tw-flex tw-flex-shrink-0 tw-items-center tw-justify-center tw-rounded-lg tw-bg-grey-2/70 tw-p-2.5">
                                        <Ticket variant="Bold" size="20" />
                                    </div>
                                    <div className="tw-flex tw-flex-1 tw-flex-col tw-gap-1">
                                        <div className="tw-flex tw-flex-wrap tw-items-center tw-gap-2">
                                            <span className="tw-text-base tw-text-white">{panel.name}</span>
                                            {!panel.enabled && (
                                                <span className="tw-rounded tw-bg-red-500/20 tw-px-2 tw-py-0.5 tw-text-xs tw-text-red-400">
                                                    {strings.tickets_disabled || 'Disabled'}
                                                </span>
                                            )}
                                        </div>
                                        <div className="tw-flex tw-flex-wrap tw-items-center tw-gap-3 tw-text-sm tw-text-grey-text2 md:tw-gap-3 md:tw-text-sm sm:tw-gap-2 sm:tw-text-xs">
                                            <span className="tw-duration-200 group-hover:tw-text-grey-text3">
                                                #{channelName}
                                            </span>
                                            <span className="tw-duration-200 group-hover:tw-text-grey-text3">
                                                {panel.button_label}
                                            </span>
                                            <span className="tw-duration-200 group-hover:tw-text-grey-text3">
                                                {strings.tickets_limit || 'Limit'}: {panel.user_limit}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                <div className="tw-flex tw-w-auto tw-items-center tw-gap-2 md:tw-mt-0 md:tw-w-auto sm:tw-mt-3 sm:tw-w-full">
                                    <button
                                        onClick={() => editPanel(panel)}
                                        className="tw-btn tw-flex tw-items-center tw-gap-2 tw-px-8 tw-text-sm md:tw-min-w-[66px] md:tw-flex-initial md:tw-px-4 sm:tw-min-w-0 sm:tw-flex-1 sm:tw-px-3"
                                    >
                                        <span>{strings.edit || 'Edit'}</span>
                                    </button>

                                    <Dropdown
                                        trigger="click"
                                        overlay={
                                            <ul className="dropdown__content--embed-actions tw-p-3">
                                                <button
                                                    onClick={(e) => {
                                                        e.preventDefault();
                                                        e.stopPropagation();
                                                        duplicatePanel(panel);
                                                    }}
                                                    className="tw-w-full"
                                                    disabled={loading.duplicating === panel.id}
                                                >
                                                    <li className="tw-flex tw-items-center tw-gap-3">
                                                        {loading.duplicating === panel.id && LoadingIcon}
                                                        <Copy size="16" />
                                                        <span>{strings.tickets_duplicate || 'Duplicate'}</span>
                                                    </li>
                                                </button>

                                                <button
                                                    onClick={(e) => {
                                                        e.preventDefault();
                                                        e.stopPropagation();
                                                        setConfirmDelete({ show: true, panel, loading: false });
                                                    }}
                                                    className="delete tw-w-full"
                                                >
                                                    <li className="tw-flex tw-items-center tw-gap-3">
                                                        <Trash size="16" />
                                                        <span>{strings.delete || 'Delete'}</span>
                                                    </li>
                                                </button>
                                            </ul>
                                        }
                                    >
                                        <div className="tw-cursor-pointer tw-pt-1">
                                            <svg
                                                width="23"
                                                height="24"
                                                viewBox="0 0 23 24"
                                                fill="none"
                                                xmlns="http://www.w3.org/2000/svg"
                                                className="tw-fill-[#9292A0] tw-duration-200 hover:tw-fill-[#EDEDF3]"
                                            >
                                                <circle cx="11.5" cy="5.12" r="1.5" />
                                                <circle cx="11.5" cy="12.12" r="1.5" />
                                                <circle cx="11.5" cy="19.12" r="1.5" />
                                            </svg>
                                        </div>
                                    </Dropdown>
                                </div>
                            </div>
                        );
                    })
                )}
            </div>
        </div>
    );
}

export default Panels;
