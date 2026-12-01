package com.tradingsystem.spring_boot_app.service;

import com.tradingsystem.domain.entities.Account;
import com.tradingsystem.domain.entities.Instrument;
import com.tradingsystem.domain.entities.User;
import com.tradingsystem.domain.enums.AssetClass;
import com.tradingsystem.domain.enums.TradingStatus;
import com.tradingsystem.domain.enums.UserStatus;
import com.tradingsystem.exception.AccountNotActiveException;
import com.tradingsystem.exception.AccountNotFoundException;
import com.tradingsystem.exception.InstrumentNotFoundException;
import com.tradingsystem.exception.InvalidOrderArgumentException;
import com.tradingsystem.spring_boot_app.dto.InstrumentResponse;
import com.tradingsystem.spring_boot_app.dto.WatchlistResponse;
import com.tradingsystem.spring_boot_app.exception.DefaultWatchlistProtectedException;
import com.tradingsystem.spring_boot_app.kafka.QuotePayload;
import com.tradingsystem.spring_boot_app.mapper.AccountMapper;
import com.tradingsystem.spring_boot_app.mapper.InstrumentMapper;
import com.tradingsystem.spring_boot_app.mapper.WatchlistMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;

import java.math.BigDecimal;
import java.util.List;
import java.util.NoSuchElementException;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class WatchlistServiceTest {

    @Mock
    private WatchlistMapper watchlists;
    @Mock
    private AccountMapper accounts;
    @Mock
    private InstrumentMapper instruments;

    private LatestPriceCache prices;
    private WatchlistService service;

    private static final String USER_ID = "550e8400-e29b-41d4-a716-446655440001";

    @BeforeEach
    void setUp() {
        prices = new LatestPriceCache();
        service = new WatchlistService(watchlists, accounts, instruments, prices);
    }

    private Account account() {
        User holder = new User(USER_ID, "Priya", "Menon", "p@example.com", null, "hash", UserStatus.ACTIVE);
        return new Account(1L, "ACC-1", holder, new BigDecimal("1000.00"), TradingStatus.ACTIVE, 0L);
    }

    @Test
    void getWatchlistsCreatesDefaultWhenMissing() {
        when(accounts.findAccountById(1L)).thenReturn(Optional.of(account()));
        when(watchlists.findDefaultWatchlistByUserId(USER_ID)).thenReturn(Optional.empty());
        when(watchlists.findWatchlistsByUserId(USER_ID)).thenReturn(List.of(
                new WatchlistMapper.WatchlistRow(7L, USER_ID, "Default", true)));
        when(watchlists.findInstrumentsByWatchlistId(7L)).thenReturn(List.of());

        List<WatchlistResponse> result = service.getWatchlists(1L);

        assertEquals(1, result.size());
        assertTrue(result.get(0).isDefault());
    }

    @Test
    void watchlistDetailUsesCachedLivePrice() {
        when(accounts.findAccountById(1L)).thenReturn(Optional.of(account()));
        when(watchlists.findWatchlistById(7L)).thenReturn(
                Optional.of(new WatchlistMapper.WatchlistRow(7L, USER_ID, "Default", true)));
        when(watchlists.findInstrumentsByWatchlistId(7L)).thenReturn(
                List.of(new WatchlistMapper.WatchlistInstrumentRow("AAPL", "Apple Inc.")));
        prices.update(new QuotePayload("AAPL", new BigDecimal("245.30"), new BigDecimal("245.20"),
                new BigDecimal("245.40"), "USD", new BigDecimal("1.25"), new BigDecimal("0.51"),
                new BigDecimal("244.05"), "open", false, "2026-09-28T09:14:58Z"));

        var detail = service.getWatchlist(1L, 7L);

        assertEquals(1, detail.stocks().size());
        assertEquals(new BigDecimal("245.30"), detail.stocks().get(0).price());
        assertEquals(new BigDecimal("1.25"), detail.stocks().get(0).change());
    }

    @Test
    void watchlistDetailFallsBackToReferencePriceWithoutQuote() {
        when(accounts.findAccountById(1L)).thenReturn(Optional.of(account()));
        when(watchlists.findWatchlistById(7L)).thenReturn(
                Optional.of(new WatchlistMapper.WatchlistRow(7L, USER_ID, "Default", true)));
        when(watchlists.findInstrumentsByWatchlistId(7L)).thenReturn(
                List.of(new WatchlistMapper.WatchlistInstrumentRow("AAPL", "Apple Inc.")));
        when(watchlists.findReferencePriceBySymbol("AAPL")).thenReturn(Optional.of(new BigDecimal("224.12")));

        var detail = service.getWatchlist(1L, 7L);

        assertEquals(new BigDecimal("224.12"), detail.stocks().get(0).price());
    }

    @Test
    void addInstrumentIsIdempotentViaOnConflict() {
        when(accounts.findAccountById(1L)).thenReturn(Optional.of(account()));
        when(watchlists.findWatchlistById(7L)).thenReturn(
                Optional.of(new WatchlistMapper.WatchlistRow(7L, USER_ID, "Default", true)));
        Instrument aapl = new Instrument(1L, "AAPL", "Apple Inc.", AssetClass.EQUITY, "USD");
        when(instruments.findInstrumentBySymbol("AAPL")).thenReturn(Optional.of(aapl));
        when(watchlists.findInstrumentIdBySymbol("AAPL")).thenReturn(Optional.of(1L));
        when(watchlists.findReferencePriceBySymbol("AAPL")).thenReturn(Optional.of(new BigDecimal("224.12")));

        var added = service.addInstrument(1L, 7L, "aapl");

        assertEquals("AAPL", added.symbol());
    }

    private void stubOwner() {
        when(accounts.findAccountById(1L)).thenReturn(Optional.of(account()));
    }

    private void stubOwnedList(long id, String name, Boolean isDefault) {
        stubOwner();
        when(watchlists.findWatchlistById(id)).thenReturn(
                Optional.of(new WatchlistMapper.WatchlistRow(id, USER_ID, name, isDefault)));
    }

    private void stubExistingDefault() {
        when(watchlists.findDefaultWatchlistByUserId(USER_ID)).thenReturn(
                Optional.of(new WatchlistMapper.WatchlistRow(7L, USER_ID, "Default", true)));
    }

    @Test
    void userIdForUnknownAccountIsAccountNotFound() {
        when(accounts.findAccountById(1L)).thenReturn(Optional.empty());

        assertThrows(AccountNotFoundException.class, () -> service.userIdForAccount(1L));
    }

    @Test
    void userIdFallsBackToLookupWhenHolderNotLoaded() {
        Account bare = mock(Account.class);
        when(bare.getHolder()).thenReturn(null);
        when(accounts.findAccountById(1L)).thenReturn(Optional.of(bare));
        when(accounts.findUserIdByAccountId(1L)).thenReturn(Optional.of(USER_ID));

        assertEquals(USER_ID, service.userIdForAccount(1L));
    }

    @Test
    void userIdFallbackMissingIsAccountNotFound() {
        Account bare = mock(Account.class);
        when(bare.getHolder()).thenReturn(null);
        when(accounts.findAccountById(1L)).thenReturn(Optional.of(bare));
        when(accounts.findUserIdByAccountId(1L)).thenReturn(Optional.empty());

        assertThrows(AccountNotFoundException.class, () -> service.userIdForAccount(1L));
    }

    @Test
    void ensureDefaultSeedsExistingDefaultWithKnownSymbols() {
        stubExistingDefault();
        when(watchlists.findInstrumentIdBySymbol("AAPL")).thenReturn(Optional.of(1L));
        when(watchlists.findInstrumentIdBySymbol("MSFT")).thenReturn(Optional.of(2L));

        service.ensureDefaultWatchlist(USER_ID);

        verify(watchlists).insertWatchlistInstrument(7L, 1L);
        verify(watchlists).insertWatchlistInstrument(7L, 2L);
        verify(watchlists, times(2)).insertWatchlistInstrument(anyLong(), anyLong());
        verify(watchlists, never()).insertWatchlist(anyLong(), anyString(), anyString(), any(), anyBoolean());
    }

    @Test
    void ensureDefaultSkipsSymbolsThatFailToSeed() {
        stubExistingDefault();
        when(watchlists.findInstrumentIdBySymbol("AAPL")).thenThrow(new RuntimeException("db hiccup"));
        when(watchlists.findInstrumentIdBySymbol("NFLX")).thenReturn(Optional.of(8L));

        service.ensureDefaultWatchlist(USER_ID);

        verify(watchlists).insertWatchlistInstrument(7L, 8L);
    }

    @Test
    void ensureDefaultAdoptsLegacyListNamedDefault() {
        when(watchlists.findDefaultWatchlistByUserId(USER_ID)).thenReturn(Optional.empty());
        when(watchlists.findWatchlistsByUserId(USER_ID)).thenReturn(List.of(
                new WatchlistMapper.WatchlistRow(3L, USER_ID, "Tech", false),
                new WatchlistMapper.WatchlistRow(4L, USER_ID, "default", false)));
        when(watchlists.findInstrumentIdBySymbol("AAPL")).thenReturn(Optional.of(1L));

        service.ensureDefaultWatchlist(USER_ID);

        verify(watchlists).insertWatchlistInstrument(4L, 1L);
        verify(watchlists, never()).nextWatchlistId();
    }

    @Test
    void ensureDefaultCreatesAndSeedsNewDefault() {
        when(watchlists.findDefaultWatchlistByUserId(USER_ID)).thenReturn(Optional.empty());
        when(watchlists.findWatchlistsByUserId(USER_ID)).thenReturn(List.of());
        when(watchlists.nextWatchlistId()).thenReturn(9L);
        when(watchlists.findInstrumentIdBySymbol("TSLA")).thenReturn(Optional.of(5L));

        service.ensureDefaultWatchlist(USER_ID);

        verify(watchlists).insertWatchlist(9L, USER_ID, "Default", "Default watchlist", true);
        verify(watchlists).insertWatchlistInstrument(9L, 5L);
    }

    @Test
    void ensureDefaultLosingCreationRaceDoesNotSeed() {
        when(watchlists.findDefaultWatchlistByUserId(USER_ID)).thenReturn(Optional.empty());
        when(watchlists.findWatchlistsByUserId(USER_ID)).thenReturn(List.of());
        when(watchlists.nextWatchlistId()).thenReturn(9L);
        doThrow(new DuplicateKeyException("dup")).when(watchlists)
                .insertWatchlist(9L, USER_ID, "Default", "Default watchlist", true);

        service.ensureDefaultWatchlist(USER_ID);

        verify(watchlists, never()).findInstrumentIdBySymbol(anyString());
    }

    @Test
    void ensureDefaultConstraintFailureDegradesQuietly() {
        when(watchlists.findDefaultWatchlistByUserId(USER_ID)).thenReturn(Optional.empty());
        when(watchlists.findWatchlistsByUserId(USER_ID)).thenReturn(List.of());
        when(watchlists.nextWatchlistId()).thenThrow(new DataIntegrityViolationException("fk"));

        service.ensureDefaultWatchlist(USER_ID);

        verify(watchlists, never()).findInstrumentIdBySymbol(anyString());
    }

    @Test
    void getWatchlistsFlagsDefaultByNameAndListsSymbols() {
        stubOwner();
        stubExistingDefault();
        when(watchlists.findWatchlistsByUserId(USER_ID)).thenReturn(List.of(
                new WatchlistMapper.WatchlistRow(7L, USER_ID, "DEFAULT", null),
                new WatchlistMapper.WatchlistRow(8L, USER_ID, "Tech", null)));
        when(watchlists.findInstrumentsByWatchlistId(7L)).thenReturn(List.of());
        when(watchlists.findInstrumentsByWatchlistId(8L)).thenReturn(List.of(
                new WatchlistMapper.WatchlistInstrumentRow("NVDA", "Nvidia")));

        List<WatchlistResponse> result = service.getWatchlists(1L);

        assertTrue(result.get(0).isDefault());
        assertFalse(result.get(1).isDefault());
        assertEquals(List.of("NVDA"), result.get(1).symbols());
    }

    @Test
    void createWatchlistTrimsNameAndInserts() {
        stubOwner();
        stubExistingDefault();
        when(watchlists.nextWatchlistId()).thenReturn(10L);

        WatchlistResponse created = service.createWatchlist(1L, "  Tech  ");

        verify(watchlists).insertWatchlist(10L, USER_ID, "Tech", null, false);
        assertEquals(Long.valueOf(10L), created.id());
        assertEquals("Tech", created.name());
        assertFalse(created.isDefault());
        assertTrue(created.symbols().isEmpty());
    }

    @Test
    void createWatchlistRejectsBlankOrNullName() {
        stubOwner();
        stubExistingDefault();

        assertThrows(InvalidOrderArgumentException.class, () -> service.createWatchlist(1L, "   "));
        assertThrows(InvalidOrderArgumentException.class, () -> service.createWatchlist(1L, null));
        verify(watchlists, never()).nextWatchlistId();
    }

    @Test
    void createWatchlistRejectsNameLongerThanSixty() {
        stubOwner();
        stubExistingDefault();

        assertThrows(InvalidOrderArgumentException.class, () -> service.createWatchlist(1L, "x".repeat(61)));
    }

    @Test
    void createWatchlistDuplicateNameIsReportedAsDuplicate() {
        stubOwner();
        stubExistingDefault();
        when(watchlists.nextWatchlistId()).thenReturn(10L);
        doThrow(new DuplicateKeyException("uq")).when(watchlists).insertWatchlist(10L, USER_ID, "Tech", null, false);

        DuplicateKeyException ex = assertThrows(DuplicateKeyException.class,
                () -> service.createWatchlist(1L, "Tech"));
        assertEquals("A watchlist with that name already exists.", ex.getMessage());
    }

    @Test
    void getWatchlistNotFoundIsNoSuchElement() {
        stubOwner();
        when(watchlists.findWatchlistById(99L)).thenReturn(Optional.empty());

        assertThrows(NoSuchElementException.class, () -> service.getWatchlist(1L, 99L));
    }

    @Test
    void getWatchlistOwnedBySomeoneElseIsRejected() {
        stubOwner();
        when(watchlists.findWatchlistById(7L)).thenReturn(Optional.of(
                new WatchlistMapper.WatchlistRow(7L, "someone-else", "Tech", false)));

        assertThrows(AccountNotActiveException.class, () -> service.getWatchlist(1L, 7L));
    }

    @Test
    void getWatchlistUsesZeroChangeWhenQuoteHasNone() {
        stubOwnedList(8L, "Tech", false);
        when(watchlists.findInstrumentsByWatchlistId(8L)).thenReturn(
                List.of(new WatchlistMapper.WatchlistInstrumentRow("AAPL", "Apple Inc.")));
        prices.update(new QuotePayload("AAPL", new BigDecimal("245.30"), null, null, "USD",
                null, null, null, "closed", true, "2026-09-28T09:14:58Z"));

        var detail = service.getWatchlist(1L, 8L);

        assertFalse(detail.isDefault());
        assertEquals(BigDecimal.ZERO, detail.stocks().get(0).change());
        assertEquals(BigDecimal.ZERO, detail.stocks().get(0).changePercent());
    }

    @Test
    void deleteDefaultWatchlistIsProtected() {
        stubOwnedList(7L, "Default", true);

        assertThrows(DefaultWatchlistProtectedException.class, () -> service.deleteWatchlist(1L, 7L));
        verify(watchlists, never()).deleteWatchlist(anyLong());
    }

    @Test
    void deleteListNamedDefaultIsProtectedEvenWithoutFlag() {
        stubOwnedList(7L, "default", false);

        assertThrows(DefaultWatchlistProtectedException.class, () -> service.deleteWatchlist(1L, 7L));
    }

    @Test
    void deleteCustomWatchlistRemovesMembersThenList() {
        stubOwnedList(8L, "Tech", false);

        service.deleteWatchlist(1L, 8L);

        verify(watchlists).deleteAllWatchlistInstruments(8L);
        verify(watchlists).deleteWatchlist(8L);
    }

    @Test
    void addBlankSymbolIsInvalid() {
        stubOwnedList(8L, "Tech", false);

        assertThrows(InvalidOrderArgumentException.class, () -> service.addInstrument(1L, 8L, "  "));
        assertThrows(InvalidOrderArgumentException.class, () -> service.addInstrument(1L, 8L, null));
    }

    @Test
    void addUnknownSymbolIsInstrumentNotFound() {
        stubOwnedList(8L, "Tech", false);
        when(instruments.findInstrumentBySymbol("NOPE")).thenReturn(Optional.empty());

        assertThrows(InstrumentNotFoundException.class, () -> service.addInstrument(1L, 8L, "nope"));
    }

    @Test
    void addSymbolWithoutInstrumentIdIsInstrumentNotFound() {
        stubOwnedList(8L, "Tech", false);
        when(instruments.findInstrumentBySymbol("AAPL")).thenReturn(Optional.of(
                new Instrument(1L, "AAPL", "Apple Inc.", AssetClass.EQUITY, "USD")));
        when(watchlists.findInstrumentIdBySymbol("AAPL")).thenReturn(Optional.empty());

        assertThrows(InstrumentNotFoundException.class, () -> service.addInstrument(1L, 8L, "AAPL"));
        verify(watchlists, never()).insertWatchlistInstrument(anyLong(), anyLong());
    }

    @Test
    void removeInstrumentDeletesUppercasedSymbol() {
        stubOwnedList(8L, "Tech", false);

        service.removeInstrument(1L, 8L, " aapl ");

        verify(watchlists).deleteWatchlistInstrumentBySymbol(8L, "AAPL");
    }

    @Test
    void removeBlankSymbolIsANoOp() {
        stubOwnedList(8L, "Tech", false);

        service.removeInstrument(1L, 8L, null);
        service.removeInstrument(1L, 8L, "  ");

        verify(watchlists, never()).deleteWatchlistInstrumentBySymbol(anyLong(), anyString());
    }

    @Test
    void searchMatchesSymbolOrNameCaseInsensitively() {
        when(instruments.findInstrumentsByStatus("ACTIVE")).thenReturn(List.of(
                new Instrument(1L, "AAPL", "Apple Inc.", AssetClass.EQUITY, "USD"),
                new Instrument(2L, "MSFT", "Microsoft", AssetClass.EQUITY, "USD"),
                new Instrument(3L, "PNAP", "Pineapple Corp", AssetClass.EQUITY, "USD")));
        when(watchlists.findReferencePriceBySymbol(anyString())).thenReturn(Optional.empty());

        List<InstrumentResponse> found = service.searchInstruments(" APPLE ");

        assertEquals(List.of("AAPL", "PNAP"), found.stream().map(InstrumentResponse::symbol).toList());
        assertEquals(BigDecimal.ZERO, found.get(0).price());
    }

    @Test
    void searchWithNullQueryReturnsWholeCatalog() {
        when(instruments.findInstrumentsByStatus("ACTIVE")).thenReturn(List.of(
                new Instrument(1L, "AAPL", "Apple Inc.", AssetClass.EQUITY, "USD"),
                new Instrument(2L, "MSFT", "Microsoft", AssetClass.EQUITY, "USD")));

        assertEquals(2, service.searchInstruments(null).size());
    }
}
