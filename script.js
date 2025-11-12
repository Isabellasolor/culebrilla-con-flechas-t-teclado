// Configuración del juego
let canvas, ctx;
const gridSize = 20; // Tamaño de cada cuadrado (aumentado)
const tileCount = 20; // Número de cuadrados en el canvas

// Variables del juego
let snake = [{ x: 10, y: 10 }];
let food = {};
let dx = 0;
let dy = 0;
let score = 0;
let highScore = localStorage.getItem('snakeHighScore') || 0;
let gameRunning = false;
let gamePaused = false;
let gameLoop;
let keyboardMode = false; // false = cámara, true = teclado

// Elementos del DOM
let video, predictionDiv, statusMessage, scoreDisplay, highScoreDisplay;
let startBtn, pauseBtn, restartCameraBtn, keyboardControlBtn, controlMode;

// Modelo de Teachable Machine
let model, labelContainer, maxPredictions;
let cameraReady = false;
const modelURL = 'https://teachablemachine.withgoogle.com/models/duFPN3gTe/';
const modelURLMetadata = modelURL + 'metadata.json';
const modelURLModel = modelURL + 'model.json';

// Inicializar elementos del DOM
function initializeDOM() {
    canvas = document.getElementById('gameCanvas');
    ctx = canvas.getContext('2d');
    canvas.width = gridSize * tileCount;
    canvas.height = gridSize * tileCount;
    
    video = document.getElementById('video');
    predictionDiv = document.getElementById('prediction');
    statusMessage = document.getElementById('statusMessage');
    scoreDisplay = document.getElementById('score');
    highScoreDisplay = document.getElementById('highScore');
    startBtn = document.getElementById('startBtn');
    pauseBtn = document.getElementById('pauseBtn');
    restartCameraBtn = document.getElementById('restartCameraBtn');
    keyboardControlBtn = document.getElementById('keyboardControlBtn');
    controlMode = document.getElementById('controlMode');
    
    // Inicializar puntuación
    highScoreDisplay.textContent = highScore;
    
    // Inicializar comida
    generateFood();
    drawGame();
    
    // Agregar event listeners
    startBtn.addEventListener('click', startGame);
    pauseBtn.addEventListener('click', togglePause);
    restartCameraBtn.addEventListener('click', restartCamera);
    keyboardControlBtn.addEventListener('click', toggleKeyboardMode);
    
    // Event listeners para teclado
    document.addEventListener('keydown', handleKeyPress);
}

// Verificar que las bibliotecas estén cargadas
function waitForLibraries() {
    return new Promise((resolve, reject) => {
        let attempts = 0;
        const maxAttempts = 100;
        
        const checkLibraries = () => {
            attempts++;
            
            // Verificar diferentes formas en que puede estar disponible tmImage
            const tmImageAvailable = typeof tmImage !== 'undefined' || 
                                     (typeof window !== 'undefined' && window.tmImage) ||
                                     (typeof global !== 'undefined' && global.tmImage);
            
            const tfAvailable = typeof tf !== 'undefined' || 
                               (typeof window !== 'undefined' && window.tf) ||
                               (typeof global !== 'undefined' && global.tf);
            
            if (tmImageAvailable && tfAvailable) {
                console.log('Bibliotecas cargadas correctamente');
                // Asegurar que tmImage esté disponible globalmente
                if (typeof tmImage === 'undefined' && window.tmImage) {
                    window.tmImage = window.tmImage;
                }
                resolve();
            } else if (attempts >= maxAttempts) {
                console.error('tmImage disponible:', tmImageAvailable, 'tf disponible:', tfAvailable);
                reject(new Error('Timeout esperando las bibliotecas. tmImage o tf no están disponibles.'));
            } else {
                setTimeout(checkLibraries, 100);
            }
        };
        
        checkLibraries();
    });
}

// Cargar modelo de Teachable Machine
async function init() {
    try {
        if (predictionDiv) {
            predictionDiv.textContent = 'Cargando bibliotecas...';
        }
        
        // Esperar a que las bibliotecas estén disponibles
        await waitForLibraries();
        
        if (predictionDiv) {
            predictionDiv.textContent = 'Cargando modelo...';
        }
        
        // Asegurar que tmImage esté disponible
        const tmImageLib = typeof tmImage !== 'undefined' ? tmImage : 
                          (typeof window !== 'undefined' && window.tmImage) ? window.tmImage : null;
        
        if (!tmImageLib) {
            throw new Error('tmImage no está disponible. Verifica que las bibliotecas se hayan cargado correctamente.');
        }
        
        model = await tmImageLib.load(modelURLModel, modelURLMetadata);
        maxPredictions = model.getTotalClasses();
        console.log('Modelo cargado correctamente');
        
        // Iniciar cámara
        await startCamera();
        
    } catch (error) {
        console.error('Error al cargar el modelo:', error);
        if (predictionDiv) {
            predictionDiv.textContent = 'Error al cargar el modelo';
        }
        alert('Error al cargar el modelo. Por favor, verifica tu conexión a internet y recarga la página.');
    }
}

// Iniciar cámara
async function startCamera() {
    try {
        // Verificar si el navegador soporta getUserMedia
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            throw new Error('Tu navegador no soporta acceso a la cámara');
        }

        if (predictionDiv) {
            predictionDiv.textContent = 'Solicitando acceso a la cámara...';
        }
        
        const stream = await navigator.mediaDevices.getUserMedia({
            video: { 
                width: { ideal: 320 }, 
                height: { ideal: 240 },
                facingMode: 'user'
            }
        });
        
        if (!video) {
            throw new Error('Elemento de video no encontrado');
        }
        
        video.srcObject = stream;
        
        // Esperar a que el video esté listo
        await new Promise((resolve, reject) => {
            video.onloadedmetadata = () => {
                video.play()
                    .then(() => {
                        // Esperar un frame adicional para asegurar que el video esté reproduciéndose
                        setTimeout(() => {
                            cameraReady = true;
                            if (predictionDiv) {
                                predictionDiv.textContent = 'Cámara lista. Esperando gestos...';
                            }
                            resolve();
                        }, 500);
                    })
                    .catch(reject);
            };
            video.onerror = reject;
        });
        
        // Iniciar predicción después de que la cámara esté lista
        predict();
        
    } catch (error) {
        console.error('Error al acceder a la cámara:', error);
        cameraReady = false;
        if (predictionDiv) {
            predictionDiv.textContent = 'Error: No se pudo acceder a la cámara';
        }
        
        let errorMessage = 'No se pudo acceder a la cámara. ';
        if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
            errorMessage += 'Por favor, permite el acceso a la cámara en la configuración del navegador.';
        } else if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
            errorMessage += 'No se encontró ninguna cámara conectada.';
        } else {
            errorMessage += 'Verifica que tu dispositivo tenga una cámara y que esté disponible.';
        }
        
        alert(errorMessage);
    }
}

// Función de predicción
async function predict() {
    // Verificar que todo esté listo
    if (!model || !cameraReady || !video || !video.readyState || video.readyState !== 4) {
        requestAnimationFrame(predict);
        return;
    }

    // Verificar que el video tenga dimensiones válidas
    if (video.videoWidth === 0 || video.videoHeight === 0) {
        requestAnimationFrame(predict);
        return;
    }

    try {
        const prediction = await model.predict(video);
        
        // Encontrar la clase con mayor probabilidad
        let maxProb = 0;
        let predictedClass = '';
        
        for (let i = 0; i < maxPredictions; i++) {
            const prob = prediction[i].probability;
            if (prob > maxProb) {
                maxProb = prob;
                predictedClass = prediction[i].className;
            }
        }

        // Mostrar predicción
        if (predictedClass && predictionDiv) {
            predictionDiv.textContent = `${predictedClass} (${(maxProb * 100).toFixed(1)}%)`;
        }

        // Controlar la serpiente según la predicción
        if (gameRunning && !gamePaused) {
            handleDirection(predictedClass, maxProb);
        }
    } catch (error) {
        console.error('Error en la predicción:', error);
        // Continuar intentando aunque haya un error
    }

    // Continuar predicción
    requestAnimationFrame(predict);
}

// Manejar dirección según la predicción
function handleDirection(predictedClass, probability) {
    // No cambiar dirección si está en modo teclado
    if (keyboardMode) return;
    
    // Solo cambiar dirección si la probabilidad es mayor a 0.7
    if (probability < 0.7) return;

    // Si detecta Diagonal, mostrar mensaje
    if (predictedClass.toLowerCase() === 'diagonal') {
        showStatusMessage('Movimiento indeterminado');
        return;
    }

    // Cambiar dirección según la clase detectada
    const direction = predictedClass.toLowerCase();
    
    // Evitar movimiento inverso
    if (direction === 'arriba' && dy !== 1) {
        dx = 0;
        dy = -1;
    } else if (direction === 'abajo' && dy !== -1) {
        dx = 0;
        dy = 1;
    } else if (direction === 'izquierda' && dx !== 1) {
        dx = -1;
        dy = 0;
    } else if (direction === 'derecha' && dx !== -1) {
        dx = 1;
        dy = 0;
    }
}

// Alternar entre modo cámara y teclado
function toggleKeyboardMode() {
    keyboardMode = !keyboardMode;
    
    if (keyboardMode) {
        keyboardControlBtn.textContent = 'Control Cámara';
        keyboardControlBtn.classList.add('active');
        if (controlMode) {
            controlMode.textContent = 'Modo: Teclado (Usa las flechas)';
            controlMode.classList.add('keyboard-active');
        }
    } else {
        keyboardControlBtn.textContent = 'Control Teclado';
        keyboardControlBtn.classList.remove('active');
        if (controlMode) {
            controlMode.textContent = 'Modo: Cámara';
            controlMode.classList.remove('keyboard-active');
        }
    }
}

// Manejar teclas presionadas
function handleKeyPress(event) {
    // Solo procesar si está en modo teclado y el juego está corriendo
    if (!keyboardMode || !gameRunning || gamePaused) return;
    
    // Prevenir comportamiento por defecto para las flechas
    const key = event.key;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(key)) {
        event.preventDefault();
    }
    
    // Cambiar dirección según la tecla presionada
    if (key === 'ArrowUp' && dy !== 1) {
        dx = 0;
        dy = -1;
    } else if (key === 'ArrowDown' && dy !== -1) {
        dx = 0;
        dy = 1;
    } else if (key === 'ArrowLeft' && dx !== 1) {
        dx = -1;
        dy = 0;
    } else if (key === 'ArrowRight' && dx !== -1) {
        dx = 1;
        dy = 0;
    }
}

// Mostrar mensaje de estado
function showStatusMessage(message) {
    statusMessage.textContent = message;
    statusMessage.classList.add('show');
    
    setTimeout(() => {
        statusMessage.classList.remove('show');
    }, 1000);
}

// Generar comida
function generateFood() {
    food = {
        x: Math.floor(Math.random() * tileCount),
        y: Math.floor(Math.random() * tileCount)
    };
    
    // Asegurar que la comida no esté en la serpiente
    for (let segment of snake) {
        if (segment.x === food.x && segment.y === food.y) {
            generateFood();
            return;
        }
    }
}

// Dibujar juego
function drawGame() {
    if (!canvas || !ctx) return;
    
    // Limpiar canvas
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Dibujar comida solo si existe
    if (food && food.x !== undefined && food.y !== undefined) {
        ctx.fillStyle = '#ff4757';
        ctx.fillRect(food.x * gridSize, food.y * gridSize, gridSize, gridSize);
    }

    // Dibujar serpiente
    ctx.fillStyle = '#2ed573';
    for (let segment of snake) {
        ctx.fillRect(segment.x * gridSize, segment.y * gridSize, gridSize, gridSize);
    }

    // Dibujar cabeza con color diferente
    if (snake.length > 0) {
        ctx.fillStyle = '#1e90ff';
        ctx.fillRect(snake[0].x * gridSize, snake[0].y * gridSize, gridSize, gridSize);
    }
}

// Actualizar juego
function updateGame() {
    if (!gameRunning || gamePaused) return;

    // Mover serpiente
    const head = { x: snake[0].x + dx, y: snake[0].y + dy };

    // Verificar colisiones con las paredes
    if (head.x < 0 || head.x >= tileCount || head.y < 0 || head.y >= tileCount) {
        gameOver();
        return;
    }

    // Verificar colisión consigo misma
    for (let segment of snake) {
        if (head.x === segment.x && head.y === segment.y) {
            gameOver();
            return;
        }
    }

    snake.unshift(head);

    // Verificar si come la comida
    if (head.x === food.x && head.y === food.y) {
        score++;
        scoreDisplay.textContent = score;
        generateFood();
    } else {
        snake.pop();
    }

    drawGame();
}

// Iniciar juego
function startGame() {
    if (gameRunning) return;
    
    // Reiniciar variables
    snake = [{ x: 10, y: 10 }];
    dx = 0;
    dy = 0;
    score = 0;
    scoreDisplay.textContent = score;
    gameRunning = true;
    gamePaused = false;
    
    generateFood();
    drawGame();
    
    // Iniciar loop del juego (250ms = más lento)
    gameLoop = setInterval(updateGame, 250);
    
    startBtn.disabled = true;
    pauseBtn.disabled = false;
}

// Pausar/Reanudar juego
function togglePause() {
    if (!gameRunning) return;
    
    gamePaused = !gamePaused;
    pauseBtn.textContent = gamePaused ? 'Reanudar' : 'Pausar';
}

// Game Over
function gameOver() {
    gameRunning = false;
    gamePaused = false;
    clearInterval(gameLoop);
    
    // Actualizar récord
    if (score > highScore) {
        highScore = score;
        highScoreDisplay.textContent = highScore;
        localStorage.setItem('snakeHighScore', highScore);
    }
    
    showStatusMessage('¡Game Over!');
    
    startBtn.disabled = false;
    pauseBtn.disabled = true;
    pauseBtn.textContent = 'Pausar';
    
    // Reiniciar dirección
    dx = 0;
    dy = 0;
}

// Reiniciar cámara
async function restartCamera() {
    // Detener el stream actual si existe
    if (video && video.srcObject) {
        const tracks = video.srcObject.getTracks();
        tracks.forEach(track => track.stop());
        video.srcObject = null;
    }
    
    cameraReady = false;
    if (predictionDiv) {
        predictionDiv.textContent = 'Reiniciando cámara...';
    }
    
    try {
        await startCamera();
    } catch (error) {
        console.error('Error al reiniciar la cámara:', error);
    }
}

// Inicializar cuando la página carga
window.addEventListener('load', () => {
    initializeDOM();
    init();
});

