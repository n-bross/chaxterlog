package de.nbross.chaxterlog

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.IOException

class CounterTest {
    @Test fun readsTotals() = assertEquals(Counts(12, 30), Counter.parse(200, """{"u15":12,"o15":30,"total":42,"text":"x"}"""))

    @Test fun wifiLoginPageIsNoConnectionInsteadOfZeroVisitors() {
        assertThrows(IOException::class.java) { Counter.parse(200, "<html>Login</html>") }
        assertThrows(IOException::class.java) { Counter.parse(200, "{}") }
    }

    @Test fun serverErrorsKeepTheirText() {
        val error = assertThrows(ApiException::class.java) { Counter.parse(400, """{"error":"x","text":"Ungültige Klick-ID."}""") }
        assertEquals("Ungültige Klick-ID.", error.message)
        assertEquals(401, assertThrows(ApiException::class.java) { Counter.parse(401, """{"text":"weg"}""") }.status)
    }

    @Test fun pendingTapsShowBeforeTheServerAnswers() {
        val state = CounterState(Counts(3, 4), Counts(1, 0))
        assertEquals(listOf("4", "4", "8"), listOf(state.u15, state.o15, state.total))
        assertEquals("–", CounterState().total)
    }

    @Test fun namesAreOptional() {
        assertEquals(Counts(1, 0, Last("Nico", "18:32"), null), Counter.parse(200, """{"u15":1,"o15":0,"last":{"u15":{"name":"Nico","at":"2026-12-22T17:32:00.000Z"},"o15":null}}"""))
        assertEquals(Counts(1, 0), Counter.parse(200, """{"u15":1,"o15":0,"last":{"u15":"kaputt"}}"""))
    }
}
