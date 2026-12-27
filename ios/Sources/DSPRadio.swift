import CoreBluetooth
import UIKit

/// Bluetooth LE link to the processor. It only moves bytes; what they mean is decided in www/core.js.
final class DSPRadio: NSObject {
    private let service = CBUUID(string: "AE00")
    private let writeID = CBUUID(string: "AE01")
    private let notifyID = CBUUID(string: "AE02")

    private let emit: ([String: Any]) -> Void
    private var central: CBCentralManager!
    private var seen: [UUID: CBPeripheral] = [:]
    private var current: CBPeripheral?
    private var writer: CBCharacteristic?
    private var isOpen = false
    private var timeout: DispatchWorkItem?

    init(emit: @escaping ([String: Any]) -> Void) {
        self.emit = emit
        super.init()
        central = CBCentralManager(delegate: self, queue: .main)
    }

    func reportState() {
        let value: String
        switch central.state {
        case .poweredOn: value = "on"
        case .poweredOff: value = "off"
        case .unauthorized: value = "denied"
        default: value = "starting"
        }
        emit(["t": "radio", "v": value])
    }

    // MARK: Finding

    func scan() {
        guard central.state == .poweredOn else { return }
        // A processor that is already connected for music may not announce itself.
        for peripheral in central.retrieveConnectedPeripherals(withServices: [service]) {
            found(peripheral, name: peripheral.name, rssi: -50)
        }
        central.scanForPeripherals(withServices: nil, options: nil)
    }

    func stopScan() {
        if central.state == .poweredOn { central.stopScan() }
    }

    private func found(_ peripheral: CBPeripheral, name: String?, rssi: Int) {
        guard let name = name, !name.isEmpty else { return }
        seen[peripheral.identifier] = peripheral
        emit(["t": "found", "id": peripheral.identifier.uuidString, "name": name, "rssi": rssi])
    }

    // MARK: Connecting

    func connect(_ id: String) {
        guard central.state == .poweredOn, let uuid = UUID(uuidString: id) else { return close("failed") }
        drop()
        guard let peripheral = seen[uuid] ?? central.retrievePeripherals(withIdentifiers: [uuid]).first else {
            return close("failed")
        }
        current = peripheral
        peripheral.delegate = self
        central.connect(peripheral, options: nil)

        let work = DispatchWorkItem { [weak self] in
            guard let self = self, !self.isOpen else { return }
            self.drop()
            self.close("failed")
        }
        timeout = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 10, execute: work)
    }

    func disconnect() {
        drop()
        keepScreenOn(false)
    }

    /// Lets go of the processor without telling the screens.
    private func drop() {
        timeout?.cancel()
        timeout = nil
        isOpen = false
        writer = nil
        if let old = current {
            current = nil
            old.delegate = nil
            central.cancelPeripheralConnection(old)
        }
    }

    private func close(_ reason: String) {
        keepScreenOn(false)
        emit(["t": "close", "reason": reason])
    }

    private func keepScreenOn(_ on: Bool) {
        DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = on }
    }

    // MARK: Sending

    func write(_ hex: String) {
        guard isOpen, let peripheral = current, let writer = writer else { return }
        var data = Data(capacity: hex.count / 2)
        var index = hex.startIndex
        while let next = hex.index(index, offsetBy: 2, limitedBy: hex.endIndex), next > index {
            guard let byte = UInt8(hex[index..<next], radix: 16) else { return }
            data.append(byte)
            index = next
        }
        let kind: CBCharacteristicWriteType = writer.properties.contains(.writeWithoutResponse) ? .withoutResponse : .withResponse
        peripheral.writeValue(data, for: writer, type: kind)
    }
}

extension DSPRadio: CBCentralManagerDelegate {
    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        if central.state != .poweredOn, current != nil {
            current = nil
            writer = nil
            isOpen = false
            timeout?.cancel()
            close("lost")
        }
        reportState()
    }

    func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral,
                        advertisementData: [String: Any], rssi RSSI: NSNumber) {
        let name = advertisementData[CBAdvertisementDataLocalNameKey] as? String ?? peripheral.name
        found(peripheral, name: name, rssi: RSSI.intValue)
    }

    func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
        guard peripheral === current else { return }
        peripheral.discoverServices([service])
    }

    func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
        guard peripheral === current else { return }
        drop()
        close("failed")
    }

    func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
        guard peripheral === current else { return }
        let wasOpen = isOpen
        drop()
        close(wasOpen ? "lost" : "failed")
    }
}

extension DSPRadio: CBPeripheralDelegate {
    func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
        guard peripheral === current else { return }
        guard let match = peripheral.services?.first(where: { $0.uuid == service }) else {
            drop()
            return close("not-a-dsp")
        }
        peripheral.discoverCharacteristics([writeID, notifyID], for: match)
    }

    func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        guard peripheral === current else { return }
        let all = service.characteristics ?? []
        guard let tx = all.first(where: { $0.uuid == writeID }),
              let rx = all.first(where: { $0.uuid == notifyID }) else {
            drop()
            return close("not-a-dsp")
        }
        writer = tx
        peripheral.setNotifyValue(true, for: rx)
    }

    func peripheral(_ peripheral: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic, error: Error?) {
        guard peripheral === current, characteristic.uuid == notifyID, !isOpen else { return }
        guard error == nil, characteristic.isNotifying else {
            drop()
            return close("failed")
        }
        timeout?.cancel()
        timeout = nil
        isOpen = true
        keepScreenOn(true)
        emit(["t": "open", "name": peripheral.name ?? "XQ-48DSP V3"])
    }

    func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
        guard isOpen, peripheral === current, characteristic.uuid == notifyID, let data = characteristic.value else { return }
        emit(["t": "data", "hex": data.map { String(format: "%02x", $0) }.joined()])
    }
}
