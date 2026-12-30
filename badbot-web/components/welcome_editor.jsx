import Konva from 'konva';
import { Stage, Layer, Text, Image, Transformer } from 'react-konva';
import aspect from 'aspectratio';
import { useEffect, useRef, useState } from 'react';

function TransformerComponent({ selectedShapeName }) {
    const transformer = useRef();

    useEffect(() => checkNode());
    const checkNode = () => {
        if (!transformer.current.getStage) return;

        const stage = transformer.current.getStage();

        const selectedNode = stage.findOne('.' + selectedShapeName);
        // do nothing if selected node is already attached
        if (selectedNode === transformer.current.node()) {
            return;
        }

        if (selectedNode) {
            // attach to another node
            transformer.current.attachTo(selectedNode);
        } else {
            // remove transformer
            transformer.current.detach();
        }
        transformer.current.getLayer().batchDraw();
    };

    return <Transformer keepRatio={false} rotateEnabled={false} ref={transformer} />;
}

export default function WelcomeEditor({ state, setState, allowEdit = true }) {
    const [selectedShapeName, setSelectedShapeName] = useState(null);
    const [background, setBackground] = useState('');
    const [backgroundH, setBackgroundH] = useState(100);
    const [backgroundW, setBackgroundW] = useState(100);
    const [avatar, setAvatar] = useState({});
    const updateBackground = () => {
        if (state.backgroundType === 'transparent') {
            setBackgroundH(state.Transparent.height);
            setBackgroundW(state.Transparent.width);
            return;
        }
        const backGrounds = state.welcome_background ? state.welcome_background.split(',') : [];
        const backgroundSrc = backGrounds[Math.floor(Math.random() * backGrounds.length)];
        const background = new window.Image();
        background.src = backgroundSrc;
        background.onload = () => {
            // setState will redraw layer
            let newSize = aspect.resize(background.width, background.height, 500, 500);
            background.width = newSize[0];
            background.height = newSize[1];

            setBackground(background);
            setBackgroundH(background.height);
            setBackgroundW(background.width);
        };
    };
    const handleStageMouseDown = (e) => {
        // clicked on stage - cler selection
        if (e.target === e.target.getStage()) {
            setSelectedShapeName('');
            return;
        }
        // clicked on transformer - do nothing
        const clickedOnTransformer = e.target.getParent().className === 'Transformer';
        if (clickedOnTransformer) {
            return;
        }

        // find clicked rect by its name
        const name = e.target.name();
        const rect = state;
        if (rect) {
            setSelectedShapeName(name);
        } else {
            setSelectedShapeName('');
        }
    };
    const handleDragStart = (e) => {
        e.target.setAttrs({
            scaleX: 1.2,
            scaleY: 1.2,
        });
    };
    const handleDragEnd = (e, type) => {
        e.target.to({
            duration: 0.5,
            easing: Konva.Easings.ElasticEaseOut,
            scaleX: 1,
            scaleY: 1,
        });
        let welcomeSettings = { ...state };
        if (type === 'name') {
            if (e.target.x()) welcomeSettings.welcome_name_left = Number(e.target.x()).toFixed(2);
            if (e.target.y()) welcomeSettings.welcome_name_top = Number(e.target.y()).toFixed(2);
            if (e.target.width()) welcomeSettings.welcome_name_w = Number(e.target.width()).toFixed(2);
            if (e.target.height()) welcomeSettings.welcome_name_h = Number(e.target.height()).toFixed(2);
        } else if (type === 'text') {
            if (e.target.x()) welcomeSettings.welcome_text_left = Number(e.target.x()).toFixed(2);
            if (e.target.y()) welcomeSettings.welcome_text_top = Number(e.target.y()).toFixed(2);
            if (e.target.width()) welcomeSettings.welcome_text_w = Number(e.target.width()).toFixed(2);
            if (e.target.height()) welcomeSettings.welcome_text_h = Number(e.target.height()).toFixed(2);
        }
        setState({ welcomeSettings });
    };
    const handleChange = (e, target) => {
        const shape = e.target;
        let welcomeSettings = { ...state };
        if (target === 'avatar') {
            if (shape.x()) welcomeSettings.welcome_avatar_left = Number(shape.x() || 0).toFixed(2);
            if (shape.y()) welcomeSettings.welcome_avatar_top = Number(shape.y() || 0).toFixed(2);
            if (shape.scaleX() && shape.width())
                welcomeSettings.welcome_avatar_w = Number(shape.width() * shape.scaleX());
            if (shape.scaleY() && shape.height())
                welcomeSettings.welcome_avatar_h = Number(shape.height() * shape.scaleY());
            if (shape.rotation()) welcomeSettings.welcome_avatar_rotation = Number(shape.rotation()).toFixed(2);
        } else if (target === 'text') {
            if (shape.x()) welcomeSettings.welcome_text_left = Number(shape.x() || 0).toFixed(2);
            if (shape.y()) welcomeSettings.welcome_text_top = Number(shape.y() || 0).toFixed(2);
            if (shape.scaleX() && shape.width())
                welcomeSettings.welcome_text_w = Number(shape.width() * shape.scaleX()).toFixed(2);
            if (shape.scaleY() && shape.getFontSize())
                welcomeSettings.welcome_text_size = Number(shape.getFontSize() * shape.scaleY()).toFixed(2);
        } else if (target === 'name') {
            if (shape.x()) welcomeSettings.welcome_name_left = Number(shape.x() || 0).toFixed(2);
            if (shape.y()) welcomeSettings.welcome_name_top = Number(shape.y() || 0).toFixed(2);
            if (shape.scaleX() && shape.width())
                welcomeSettings.welcome_name_w = Number(shape.width() * shape.scaleX()).toFixed(2);
            if (shape.scaleY() && shape.getFontSize())
                welcomeSettings.welcome_name_size = Number(shape.getFontSize() * shape.scaleY()).toFixed(2);
        }
        shape.scale({ x: 1, y: 1 });
        setState({ ...welcomeSettings });
    };
    useEffect(() => {
        updateBackground();

        const avatar1 = new window.Image();
        avatar1.src = '/static/0.png';
        avatar1.onload = () => {
            const av = { ...avatar };
            av.square = avatar1;

            const avatar2 = new window.Image();
            avatar2.src = '/static/00.png';
            avatar2.onload = () => {
                av.circle = avatar2;
                setAvatar(av);
            };
        };
    }, [state]);

    if (!state) return <>No state</>;
    return (
        <>
            {/* <h1>Image Editor:</h1> */}
            <Stage
                width={backgroundW}
                height={backgroundH}
                onMouseDown={handleStageMouseDown}
                onTouchStart={handleStageMouseDown}
            >
                <Layer>
                    <Image image={state.backgroundType === 'image' && background} width={backgroundW} />
                    <Text
                        text={state.welcome_text ?? ''}
                        fontSize={state.welcome_text_size}
                        fontFamily="Noto Naskh Arabic, Noto Sans"
                        fontStyle="bold"
                        x={Number(state.welcome_text_left)}
                        y={Number(state.welcome_text_top)}
                        width={Number(state.welcome_text_w)}
                        fill={state.welcome_text_color}
                        align="center"
                        // force no scaling
                        // otherwise Transformer will change it
                        shadowBlur={0}
                        scaleX={1}
                        scaleY={1}
                        name="text"
                        // save state on dragend or transformend
                        wrap="none"
                        ellipsis={true}
                        onDragEnd={(e) => handleChange(e, 'text')}
                        onTransformEnd={(e) => handleChange(e, 'text')}
                        draggable={allowEdit}
                    />
                    <Text
                        text="BadBot"
                        fontSize={state.welcome_name_size}
                        fontFamily="Noto Naskh Arabic, Noto Sans"
                        fontStyle="bold"
                        x={Number(state.welcome_name_left)}
                        y={Number(state.welcome_name_top)}
                        fill={state.welcome_name_color}
                        width={Number(state.welcome_name_w)}
                        align={state.textAlign}
                        name="name"
                        // force no scaling
                        // otherwise Transformer will change it
                        wrap="none"
                        ellipsis={true}
                        shadowOffset={state.welcome_name_shadowOffset}
                        shadowColor={state.welcome_name_shadowColor}
                        shadowBlur={0}
                        scaleX={1}
                        scaleY={1}
                        // save state on dragend or transformend
                        onDragEnd={(e) => handleChange(e, 'name')}
                        onTransformEnd={(e) => handleChange(e, 'name')}
                        draggable={allowEdit}
                    />

                    {allowEdit ? (
                        <Image
                            image={avatar[state.avatar_type]}
                            x={Number(state.welcome_avatar_left)}
                            y={Number(state.welcome_avatar_top)}
                            width={Number(state.welcome_avatar_w)}
                            height={Number(state.welcome_avatar_h)}
                            // force no scaling
                            // otherwise Transformer will change it
                            scaleX={1}
                            scaleY={1}
                            name="rect1"
                            // save state on dragend or transformend
                            onDragEnd={(e) => handleChange(e, 'avatar')}
                            onTransformEnd={(e) => handleChange(e, 'avatar')}
                            draggable={allowEdit}
                        />
                    ) : (
                        <Image
                            image={avatar[state.avatar_type]}
                            x={Number(state.welcome_avatar_left)}
                            y={Number(state.welcome_avatar_top)}
                            width={Number(state.welcome_avatar_w)}
                            height={Number(state.welcome_avatar_h)}
                            scaleX={1}
                            scaleY={1}
                        />
                    )}
                    {<TransformerComponent selectedShapeName={selectedShapeName} />}
                </Layer>
            </Stage>
        </>
    );
}
