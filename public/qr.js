(function () {
  const QUIET_ZONE = 4;
  const FORMAT_MASK = 0;
  const EC_LEVEL_L = 1;
  const textEncoder = new TextEncoder();
  const ALPHANUMERIC_SET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";
  const VERSION_CONFIG = [
    null,
    { version: 1, size: 21, dataCodewords: 19, eccCodewords: 7, alignment: [] },
    { version: 2, size: 25, dataCodewords: 34, eccCodewords: 10, alignment: [6, 18] },
    { version: 3, size: 29, dataCodewords: 55, eccCodewords: 15, alignment: [6, 22] },
    { version: 4, size: 33, dataCodewords: 80, eccCodewords: 20, alignment: [6, 26] },
    { version: 5, size: 37, dataCodewords: 108, eccCodewords: 26, alignment: [6, 30] }
  ];
  const CAPACITY = {
    byte: [0, 17, 32, 53, 78, 106],
    alphanumeric: [0, 25, 47, 77, 114, 154]
  };

  const expTable = new Array(512).fill(0);
  const logTable = new Array(256).fill(0);
  let value = 1;

  for (let index = 0; index < 255; index += 1) {
    expTable[index] = value;
    logTable[value] = index;
    value <<= 1;
    if (value & 0x100) {
      value ^= 0x11d;
    }
  }

  for (let index = 255; index < expTable.length; index += 1) {
    expTable[index] = expTable[index - 255];
  }

  function multiply(a, b) {
    if (a === 0 || b === 0) {
      return 0;
    }

    return expTable[logTable[a] + logTable[b]];
  }

  function getGeneratorPolynomial(degree) {
    let polynomial = [1];

    for (let index = 0; index < degree; index += 1) {
      const next = new Array(polynomial.length + 1).fill(0);
      for (let offset = 0; offset < polynomial.length; offset += 1) {
        next[offset] ^= polynomial[offset];
        next[offset + 1] ^= multiply(polynomial[offset], expTable[index]);
      }
      polynomial = next;
    }

    return polynomial;
  }

  function buildErrorCorrection(data, degree) {
    const generator = getGeneratorPolynomial(degree);
    const message = data.concat(new Array(degree).fill(0));

    for (let index = 0; index < data.length; index += 1) {
      const factor = message[index];
      if (factor === 0) {
        continue;
      }

      for (let offset = 0; offset < generator.length; offset += 1) {
        message[index + offset] ^= multiply(generator[offset], factor);
      }
    }

    return message.slice(data.length);
  }

  function appendBits(target, value, bitCount) {
    for (let shift = bitCount - 1; shift >= 0; shift -= 1) {
      target.push((value >>> shift) & 1);
    }
  }

  function normalizeText(text) {
    if (/^https?:\/\/[a-z0-9.-]+\/?$/i.test(text)) {
      return text.toUpperCase();
    }

    return text;
  }

  function getMode(text) {
    return [...text].every((char) => ALPHANUMERIC_SET.includes(char)) ? "alphanumeric" : "byte";
  }

  function chooseVersion(mode, normalizedText, bytesLength) {
    const length = mode === "byte" ? bytesLength : normalizedText.length;

    for (let version = 1; version < VERSION_CONFIG.length; version += 1) {
      if (length <= CAPACITY[mode][version]) {
        return VERSION_CONFIG[version];
      }
    }

    throw new Error("La URL es demasiado larga para este generador QR integrado.");
  }

  function encodeText(text) {
    const normalizedText = normalizeText(text);
    const bytes = [...textEncoder.encode(normalizedText)];
    const mode = getMode(normalizedText);
    const config = chooseVersion(mode, normalizedText, bytes.length);
    const bits = [];

    if (mode === "alphanumeric") {
      appendBits(bits, 0b0010, 4);
      appendBits(bits, normalizedText.length, 9);

      for (let index = 0; index < normalizedText.length; index += 2) {
        const first = ALPHANUMERIC_SET.indexOf(normalizedText[index]);
        if (index + 1 < normalizedText.length) {
          const second = ALPHANUMERIC_SET.indexOf(normalizedText[index + 1]);
          appendBits(bits, first * 45 + second, 11);
        } else {
          appendBits(bits, first, 6);
        }
      }
    } else {
      appendBits(bits, 0b0100, 4);
      appendBits(bits, bytes.length, 8);
      bytes.forEach((byte) => appendBits(bits, byte, 8));
    }

    const capacity = config.dataCodewords * 8;
    appendBits(bits, 0, Math.min(4, Math.max(0, capacity - bits.length)));

    while (bits.length % 8 !== 0) {
      bits.push(0);
    }

    const data = [];
    for (let offset = 0; offset < bits.length; offset += 8) {
      let codeword = 0;
      for (let bit = 0; bit < 8; bit += 1) {
        codeword = (codeword << 1) | (bits[offset + bit] || 0);
      }
      data.push(codeword);
    }

    const padBytes = [0xec, 0x11];
    while (data.length < config.dataCodewords) {
      data.push(padBytes[data.length % 2]);
    }

    return {
      config,
      codewords: data.concat(buildErrorCorrection(data, config.eccCodewords))
    };
  }

  function createMatrix(config) {
    const { size, version, alignment } = config;
    const modules = Array.from({ length: size }, () => Array(size).fill(false));
    const functionModules = Array.from({ length: size }, () => Array(size).fill(false));

    function setFunction(row, column, dark) {
      modules[row][column] = dark;
      functionModules[row][column] = true;
    }

    function drawFinder(top, left) {
      for (let rowOffset = -1; rowOffset <= 7; rowOffset += 1) {
        for (let columnOffset = -1; columnOffset <= 7; columnOffset += 1) {
          const row = top + rowOffset;
          const column = left + columnOffset;
          if (row < 0 || row >= size || column < 0 || column >= size) {
            continue;
          }

          const insideCore =
            rowOffset >= 0 &&
            rowOffset <= 6 &&
            columnOffset >= 0 &&
            columnOffset <= 6 &&
            (rowOffset === 0 ||
              rowOffset === 6 ||
              columnOffset === 0 ||
              columnOffset === 6 ||
              (rowOffset >= 2 &&
                rowOffset <= 4 &&
                columnOffset >= 2 &&
                columnOffset <= 4));

          setFunction(row, column, insideCore);
        }
      }
    }

    function drawAlignment(centerRow, centerColumn) {
      for (let rowOffset = -2; rowOffset <= 2; rowOffset += 1) {
        for (let columnOffset = -2; columnOffset <= 2; columnOffset += 1) {
          const distance = Math.max(Math.abs(rowOffset), Math.abs(columnOffset));
          setFunction(centerRow + rowOffset, centerColumn + columnOffset, distance !== 1);
        }
      }
    }

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    if (alignment.length > 0) {
      alignment.forEach((row) => {
        alignment.forEach((column) => {
          const overlapsFinder =
            (row === 6 && column === 6) ||
            (row === 6 && column === size - 7) ||
            (row === size - 7 && column === 6);

          if (!overlapsFinder) {
            drawAlignment(row, column);
          }
        });
      });
    }

    for (let index = 8; index < size - 8; index += 1) {
      setFunction(6, index, index % 2 === 0);
      setFunction(index, 6, index % 2 === 0);
    }

    [
      [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
      [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
    ].forEach(([row, column]) => setFunction(row, column, false));

    for (let index = 0; index < 8; index += 1) {
      setFunction(8, size - 1 - index, false);
    }

    for (let index = 0; index < 7; index += 1) {
      setFunction(size - 7 + index, 8, false);
    }

    setFunction(4 * version + 9, 8, true);

    return { modules, functionModules, size };
  }

  function getFormatBits(mask) {
    const data = (EC_LEVEL_L << 3) | mask;
    let bits = data << 10;

    for (let shift = 14; shift >= 10; shift -= 1) {
      if (((bits >>> shift) & 1) === 1) {
        bits ^= 0x537 << (shift - 10);
      }
    }

    return ((data << 10) | bits) ^ 0x5412;
  }

  function drawFormatBits(matrix, formatBits) {
    const { modules, size } = matrix;
    const bit = (index) => ((formatBits >>> index) & 1) === 1;

    for (let index = 0; index <= 5; index += 1) {
      modules[8][index] = bit(index);
    }
    modules[8][7] = bit(6);
    modules[8][8] = bit(7);
    modules[7][8] = bit(8);
    for (let index = 9; index < 15; index += 1) {
      modules[14 - index][8] = bit(index);
    }

    for (let index = 0; index < 8; index += 1) {
      modules[8][size - 1 - index] = bit(index);
    }
    for (let index = 8; index < 15; index += 1) {
      modules[size - 15 + index][8] = bit(index);
    }
  }

  function drawCodewords(matrix, codewords) {
    const { modules, functionModules, size } = matrix;
    const totalBits = codewords.length * 8;
    let bitIndex = 0;
    let upward = true;

    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) {
        right -= 1;
      }

      for (let offset = 0; offset < size; offset += 1) {
        const row = upward ? size - 1 - offset : offset;

        for (let columnOffset = 0; columnOffset < 2; columnOffset += 1) {
          const column = right - columnOffset;
          if (functionModules[row][column]) {
            continue;
          }

          let dark = false;
          if (bitIndex < totalBits) {
            const value = codewords[bitIndex >>> 3];
            dark = ((value >>> (7 - (bitIndex & 7))) & 1) === 1;
            bitIndex += 1;
          }

          if ((row + column) % 2 === 0) {
            dark = !dark;
          }

          modules[row][column] = dark;
        }
      }

      upward = !upward;
    }
  }

  function toSvg(matrix) {
    const { modules, size } = matrix;
    const dimension = size + QUIET_ZONE * 2;
    const commands = [];

    for (let row = 0; row < size; row += 1) {
      for (let column = 0; column < size; column += 1) {
        if (!modules[row][column]) {
          continue;
        }

        const x = column + QUIET_ZONE;
        const y = row + QUIET_ZONE;
        commands.push(`M${x} ${y}h1v1H${x}z`);
      }
    }

    return `
      <svg viewBox="0 0 ${dimension} ${dimension}" role="img" aria-label="Código QR para unirse al tablero público de preguntas" xmlns="http://www.w3.org/2000/svg">
        <rect width="${dimension}" height="${dimension}" fill="#ffffff"></rect>
        <path d="${commands.join("")}" fill="#101010"></path>
      </svg>
    `;
  }

  function render(container, text) {
    try {
      const { config, codewords } = encodeText(text);
      const matrix = createMatrix(config);
      drawCodewords(matrix, codewords);
      drawFormatBits(matrix, getFormatBits(FORMAT_MASK));
      container.innerHTML = toSvg(matrix);
    } catch (error) {
      container.className = "qr-code empty-state";
      container.textContent = error.message;
    }
  }

  window.VCFQr = { render };
})();
